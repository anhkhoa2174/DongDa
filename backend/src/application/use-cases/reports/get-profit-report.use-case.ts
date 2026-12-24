// Use Case: Báo cáo lợi nhuận — theo chi nhánh, loại GD, ngày, từng giao dịch + cảnh báo GD lỗ
// Layer: Application — repo trả dữ liệu thô, quy tắc tính nằm ở domain/services/profit.ts
//
// Lợi nhuận = tiền về (quy ra VND tại thời điểm đổi) − tiền đưa cho khách (VND). Khấu trừ tính là lợi nhuận.
// GD nhập ngoại tệ (WU/MG trả USD, mua ngoại tệ) chốt lãi khi Quỹ Chung bán; phần chưa đổi tạm tính
// (USD: giá paid mua, ngoại tệ khác: giá mua hệ thống). Bán ngoại tệ tại quầy chốt lãi ngay trên GD bán.

import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  CentralConversionLine,
  IReportsRepository,
  ProfitSources,
  ProfitSourceTx,
} from '../../../domain/repositories/reports.repository';
import {
  ConversionPricing,
  domesticTransferProfitVnd,
  FifoLotPool,
  lotProfit,
  PROFIT_TX_TYPE_LABELS,
  providerFlow,
  ProfitTxType,
} from '../../../domain/services/profit';

const MAX_RANGE_DAYS = 366;
const PROFIT_TX_TYPES = Object.keys(PROFIT_TX_TYPE_LABELS) as ProfitTxType[];

// DONE: lãi đã chốt · PARTIAL: chốt một phần, còn lại tạm tính · PENDING: chưa chốt, tạm tính toàn bộ
// CONVERSION: (không còn sinh ra — giữ để tương thích dữ liệu/FE cũ)
export type ProfitStatus = 'DONE' | 'PARTIAL' | 'PENDING' | 'CONVERSION';

export interface ProfitRow {
  id: string;
  transactionNo: string;
  type: ProfitTxType;
  typeLabel: string;
  branchId: string;
  branchCode: string;
  branchName: string;
  businessDate: string; // YYYY-MM-DD
  createdAt: Date;
  customerName: string | null;
  createdBy: { id: string; name: string } | null; // người tạo GD (null: phiếu Quỹ Chung)
  reference: string; // MTCN / Reference / loại ngoại tệ / số phiếu
  volume: string; // vd "1,000 USD"
  valueVnd: number; // tiền đưa khách / giá trị GD (VND)
  profitVnd: number | null; // đã chốt + tạm tính; null = chưa có tỷ giá để tạm tính
  estimatedVnd: number; // phần tạm tính nằm trong profitVnd
  status: ProfitStatus;
  basis: string; // diễn giải cách tính
}

export interface ProfitGroup {
  count: number;
  profitVnd: number;
  estimatedVnd: number;
  lossCount: number;
  lossVnd: number;
  valueVnd: number;
}

export interface ProfitReport {
  dateFrom: string;
  dateTo: string;
  branchIds: string[];
  totals: ProfitGroup & { unknownCount: number; pendingCount: number };
  byBranch: Array<ProfitGroup & {
    branchId: string;
    branchCode: string;
    branchName: string;
    byType: Record<ProfitTxType, number>;
  }>;
  byType: Array<ProfitGroup & { type: ProfitTxType; label: string }>;
  byDay: Array<ProfitGroup & { date: string }>;
  rows: ProfitRow[];
  losses: ProfitRow[];
}

const emptyGroup = (): ProfitGroup => ({ count: 0, profitVnd: 0, estimatedVnd: 0, lossCount: 0, lossVnd: 0, valueVnd: 0 });

function addToGroup(group: ProfitGroup, row: ProfitRow) {
  group.count += 1;
  group.valueVnd += row.valueVnd;
  if (row.profitVnd == null) return;
  group.profitVnd += row.profitVnd;
  group.estimatedVnd += row.estimatedVnd;
  if (row.profitVnd < 0) {
    group.lossCount += 1;
    group.lossVnd += row.profitVnd;
  }
}

const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const num = (n: number, digits = 0) => n.toLocaleString('en-US', { maximumFractionDigits: digits });

@Injectable()
export class GetProfitReportUseCase {
  constructor(@Inject('IReportsRepository') private readonly reports: IReportsRepository) {}

  async execute(input: { branchIds?: string[]; dateFrom: string; dateTo: string }): Promise<ProfitReport> {
    const dateFrom = new Date(`${input.dateFrom}T00:00:00.000Z`);
    const dateToExclusive = new Date(`${input.dateTo}T00:00:00.000Z`);
    if (Number.isNaN(dateFrom.getTime()) || Number.isNaN(dateToExclusive.getTime())) {
      throw new BadRequestException('Ngày không hợp lệ');
    }
    dateToExclusive.setUTCDate(dateToExclusive.getUTCDate() + 1);
    if (dateToExclusive <= dateFrom) throw new BadRequestException('Ngày bắt đầu phải trước ngày kết thúc');
    const days = Math.round((dateToExclusive.getTime() - dateFrom.getTime()) / 86_400_000);
    if (days > MAX_RANGE_DAYS) throw new BadRequestException(`Báo cáo lợi nhuận tối đa ${MAX_RANGE_DAYS} ngày mỗi lần`);

    const branchIds = [...new Set(input.branchIds ?? [])];
    const sources = await this.reports.profitSources({ branchIds, dateFrom, dateToExclusive });
    return buildProfitReport(sources, { dateFrom: input.dateFrom, dateTo: input.dateTo, branchIds });
  }
}

// Lần bán ngoại tệ (tại quầy, hoặc chi USD cho khách WU/MG paid VND): giá đối chiếu để chốt lãi trên GD bán.
interface SaleNote { refRate: number | null; pricing: ConversionPricing }

const qcDayKey = (currency: string, date: Date) => `${currency}|${dayKey(date)}`;

// Đi qua toàn bộ lịch sử theo thời gian: nhập lô ngoại tệ và khớp FIFO các lần đổi ra VND.
function replayLots(sources: ProfitSources) {
  const pool = new FifoLotPool();
  const sales = new Map<string, SaleNote>();
  const paidBuyRates = sources.paidBuyUsdRates ?? [];

  // Giá paid mua USD hiệu lực tại thời điểm bán (không có lịch sử → giá hiện hành).
  const paidBuyAt = (at: Date): number | null => {
    const rate = paidBuyRates.find((r) => r.effectiveFrom <= at);
    return rate?.rate ?? sources.currentBuyRates.USD ?? null;
  };
  // Giá Quỹ Chung bán trong ngày (bình quân theo số lượng) theo loại tiền.
  const qcDay = new Map<string, { qty: number; vnd: number }>();
  for (const c of sources.centralConversions) {
    if (c.isBuy) continue;
    const key = qcDayKey(c.currency, c.businessDate);
    const day = qcDay.get(key) ?? { qty: 0, vnd: 0 };
    day.qty += c.amount;
    day.vnd += c.vndAmount;
    qcDay.set(key, day);
  }
  const saleRef = (currency: string, businessDate: Date, at: Date): SaleNote => {
    if (currency === 'USD') {
      const rate = paidBuyAt(at);
      return { refRate: rate, pricing: rate == null ? 'UNKNOWN' : 'REALIZED' };
    }
    const day = qcDay.get(qcDayKey(currency, businessDate));
    if (day && day.qty > 0) return { refRate: day.vnd / day.qty, pricing: 'REALIZED' };
    const estimate = sources.currentBuyRates[currency];
    return estimate == null ? { refRate: null, pricing: 'UNKNOWN' } : { refRate: estimate, pricing: 'ESTIMATED' };
  };
  const sell = (id: string, currency: string, qty: number, note: SaleNote) => {
    sales.set(id, note);
    pool.convert(currency, qty, qty * (note.refRate ?? 0), { pricing: note.pricing });
  };

  type Event = { at: number; tx?: ProfitSourceTx; central?: CentralConversionLine };
  const events: Event[] = [
    ...sources.history.map((tx) => ({ at: tx.createdAt.getTime(), tx })),
    ...sources.centralConversions.map((central) => ({ at: central.postedAt.getTime(), central })),
  ].sort((a, b) => a.at - b.at);

  for (const { tx, central } of events) {
    if (central) {
      if (central.isBuy) pool.addLot(central.id, central.currency, central.amount, central.vndAmount);
      else pool.convert(central.currency, central.amount, central.vndAmount, { carryOver: true });
      continue;
    }
    if (!tx) continue;
    if (tx.fx) {
      if (tx.fx.isBuy) pool.addLot(tx.id, tx.fx.currency, tx.fx.amount, tx.fx.vndAmount);
      else sell(tx.id, tx.fx.currency, tx.fx.amount, saleRef(tx.fx.currency, tx.businessDate, tx.createdAt));
      continue;
    }
    const flow = providerFlowOf(tx);
    if (flow?.kind === 'LOT') pool.addLot(tx.id, 'USD', flow.qty, flow.costVnd);
    else if (flow?.kind === 'CONVERSION') sell(tx.id, 'USD', flow.qty, saleRef('USD', tx.businessDate, tx.createdAt));
  }
  return { pool, sales };
}

function providerFlowOf(tx: ProfitSourceTx) {
  if (tx.wu) {
    return providerFlow({
      paidCurrency: tx.wu.paidCurrency,
      usdAmount: tx.wu.wuUsdAmount,
      vndAmount: tx.wu.wuVndAmount,
      receivedUsd: tx.wu.receivedUsd,
      receivedVnd: tx.wu.receivedVnd,
    });
  }
  if (tx.mg) {
    return providerFlow({
      paidCurrency: tx.mg.paidCurrency,
      usdAmount: tx.mg.mgUsdAmount,
      vndAmount: tx.mg.mgVndAmount,
      receivedUsd: tx.mg.receivedUsd,
      receivedVnd: tx.mg.receivedVnd,
    });
  }
  return null;
}

// Thuần — tách riêng để test không cần DB.
export function buildProfitReport(
  sources: ProfitSources,
  meta: { dateFrom: string; dateTo: string; branchIds: string[] },
): ProfitReport {
  const { pool, sales } = replayLots(sources);
  const ctx: RowContext = { pool, sales, rates: sources.currentBuyRates };

  const inPeriod = (date: Date, branchId: string) => {
    const day = dayKey(date);
    return day >= meta.dateFrom && day <= meta.dateTo
      && (!meta.branchIds.length || meta.branchIds.includes(branchId));
  };
  const rows = [
    ...sources.transactions.map((tx) => toProfitRow(tx, ctx)),
    ...sources.centralConversions
      .filter((c) => c.isBuy && inPeriod(c.businessDate, c.branch.id))
      .map((c) => centralBuyRow(c, ctx)),
  ].filter((row): row is ProfitRow => row != null);

  const totals = { ...emptyGroup(), unknownCount: 0, pendingCount: 0 };
  const branchMap = new Map<string, ProfitReport['byBranch'][number]>();
  const typeMap = new Map<ProfitTxType, ProfitGroup>(PROFIT_TX_TYPES.map((t) => [t, emptyGroup()]));
  const dayMap = new Map<string, ProfitGroup>();
  for (const row of rows) {
    addToGroup(totals, row);
    if (row.profitVnd == null) totals.unknownCount += 1;
    if (row.status === 'PENDING' || row.status === 'PARTIAL') totals.pendingCount += 1;
    let branch = branchMap.get(row.branchId);
    if (!branch) {
      branch = {
        ...emptyGroup(),
        branchId: row.branchId,
        branchCode: row.branchCode,
        branchName: row.branchName,
        byType: Object.fromEntries(PROFIT_TX_TYPES.map((t) => [t, 0])) as Record<ProfitTxType, number>,
      };
      branchMap.set(row.branchId, branch);
    }
    addToGroup(branch, row);
    branch.byType[row.type] += row.profitVnd ?? 0;
    addToGroup(typeMap.get(row.type)!, row);
    if (!dayMap.has(row.businessDate)) dayMap.set(row.businessDate, emptyGroup());
    addToGroup(dayMap.get(row.businessDate)!, row);
  }

  return {
    dateFrom: meta.dateFrom,
    dateTo: meta.dateTo,
    branchIds: meta.branchIds,
    totals,
    byBranch: [...branchMap.values()].sort((a, b) => b.profitVnd - a.profitVnd),
    byType: PROFIT_TX_TYPES.map((type) => ({ type, label: PROFIT_TX_TYPE_LABELS[type], ...typeMap.get(type)! })),
    byDay: [...dayMap.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, g]) => ({ date, ...g })),
    rows,
    losses: rows
      .filter((row) => row.profitVnd != null && row.profitVnd < 0)
      .sort((a, b) => (a.profitVnd ?? 0) - (b.profitVnd ?? 0)),
  };
}

interface RowContext {
  pool: FifoLotPool;
  sales: Map<string, SaleNote>;
  rates: Record<string, number>;
}

// Lãi của 1 lô (GD nhập ngoại tệ): phần đã chốt + phần tạm tính.
function lotResult(sourceId: string, currency: string, ctx: RowContext) {
  const lot = ctx.pool.lot(sourceId);
  if (!lot) return null;
  const rate = ctx.rates[currency] ?? null;
  const p = lotProfit(lot, rate);
  const status: ProfitStatus = p.realizedQty >= lot.qty - 1e-6
    ? 'DONE'
    : p.realizedQty > 1e-6 ? 'PARTIAL' : 'PENDING';
  const parts = [`Về ${num(lot.qty, 2)} ${currency}, giá vốn ${num(lot.costVnd / lot.qty, 2)}`];
  const realizedProceeds = lot.proceedsVnd - lot.estimatedProceedsVnd;
  if (p.realizedQty > 1e-6) parts.push(`đã chốt ${num(p.realizedQty, 2)} giá ${num(realizedProceeds / p.realizedQty, 2)}`);
  if (lot.estimatedQty > 1e-6) {
    parts.push(`đã bán ${num(lot.estimatedQty, 2)}, chờ giá QC bán (tạm tính ${num(lot.estimatedProceedsVnd / lot.estimatedQty, 2)})`);
  }
  if (lot.unknownQty > 1e-6) parts.push(`đã bán ${num(lot.unknownQty, 2)}, chưa có tỷ giá để tạm tính`);
  const rateLabel = currency === 'USD' ? 'giá paid mua' : 'giá mua hệ thống';
  if (p.pendingQty > 0) {
    parts.push(rate == null
      ? `chờ QC bán ${num(p.pendingQty, 2)} (chưa có ${rateLabel} ${currency} để tạm tính)`
      : `chờ QC bán ${num(p.pendingQty, 2)}, tạm tính ${rateLabel} ${num(rate, 2)}`);
  }
  return {
    profitVnd: p.estimatedVnd == null ? null : p.realizedVnd + p.estimatedVnd,
    estimatedVnd: p.estimatedVnd ?? 0,
    status,
    basis: parts.join(' · '),
  };
}

// Lãi chốt trên chính GD bán ngoại tệ: tiền thu (VND) − số lượng × giá đối chiếu.
function saleResult(id: string, currency: string, qty: number, proceedsVnd: number, ctx: RowContext) {
  const note = ctx.sales.get(id);
  const sold = `Bán ${num(qty, 2)} ${currency} → ${num(proceedsVnd)} VND (${num(proceedsVnd / qty, 2)})`;
  if (!note || note.refRate == null) {
    return {
      profitVnd: null,
      estimatedVnd: 0,
      status: 'PENDING' as const,
      basis: `${sold} · chưa có ${currency === 'USD' ? 'giá paid mua' : 'giá QC bán / giá mua hệ thống'} để tính`,
    };
  }
  const profitVnd = Math.round(proceedsVnd - qty * note.refRate);
  const ref = currency === 'USD'
    ? `− giá paid mua ${num(note.refRate, 2)}`
    : note.pricing === 'REALIZED'
      ? `− giá QC bán trong ngày ${num(note.refRate, 2)}`
      : `− QC chưa bán, tạm tính giá mua hệ thống ${num(note.refRate, 2)}`;
  const estimated = note.pricing === 'ESTIMATED';
  return {
    profitVnd,
    estimatedVnd: estimated ? profitVnd : 0,
    status: (estimated ? 'PENDING' : 'DONE') as ProfitStatus,
    basis: `${sold} ${ref}`,
  };
}

function toProfitRow(tx: ProfitSourceTx, ctx: RowContext): ProfitRow | null {
  const base = {
    id: tx.id,
    transactionNo: tx.transactionNo,
    branchId: tx.branch.id,
    branchCode: tx.branch.code,
    branchName: tx.branch.name,
    businessDate: dayKey(tx.businessDate),
    createdAt: tx.createdAt,
    customerName: tx.customerName,
    createdBy: tx.createdBy ?? null,
  };
  const withType = (type: ProfitTxType) => ({ ...base, type, typeLabel: PROFIT_TX_TYPE_LABELS[type] });

  if (tx.wu || tx.mg) {
    const isWu = !!tx.wu;
    const d = tx.wu
      ? { ref: tx.wu.mtcn, usd: tx.wu.wuUsdAmount, vnd: tx.wu.wuVndAmount, applied: tx.wu.appliedRate, ...tx.wu }
      : { ref: tx.mg!.referenceNo, usd: tx.mg!.mgUsdAmount, vnd: tx.mg!.mgVndAmount, applied: tx.mg!.appliedRate, ...tx.mg! };
    const flow = providerFlowOf(tx)!;
    const valueVnd = Math.round(d.receivedVnd + d.receivedUsd * d.applied);
    const common = {
      ...withType(isWu ? 'WU' : 'MG'),
      reference: d.ref,
      volume: d.paidCurrency === 'USD' ? `${num(d.usd, 2)} USD` : `${num(d.vnd)} VND`,
      valueVnd,
    };
    const deduction = d.deductionVnd ? ` · khấu trừ ${num(d.deductionVnd)}` : '';
    if (flow.kind === 'IMMEDIATE') {
      return {
        ...common,
        profitVnd: flow.profitVnd,
        estimatedVnd: 0,
        status: 'DONE',
        basis: d.paidCurrency === 'VND'
          ? `Về ${num(d.vnd)} VND − đưa khách ${num(d.receivedVnd)} VND${deduction}`
          : `Về ${num(d.usd, 2)} USD, đưa khách ${num(d.receivedUsd, 2)} USD${d.receivedVnd ? ` + ${num(d.receivedVnd)} VND` : ''}`,
      };
    }
    if (flow.kind === 'CONVERSION') {
      const sale = saleResult(tx.id, 'USD', flow.qty, flow.proceedsVnd, ctx);
      return {
        ...common,
        ...sale,
        basis: `Về ${num(d.vnd)} VND − đưa khách ${num(d.receivedVnd)} VND = ${sale.basis.replace(/^Bán /, 'chi ')}${deduction}`,
      };
    }
    const lot = lotResult(tx.id, 'USD', ctx);
    if (!lot) return null;
    return { ...common, ...lot, basis: `${lot.basis}${deduction}` };
  }

  if (tx.fx) {
    const f = tx.fx;
    const common = {
      ...withType(f.isBuy ? 'FX_BUY' : 'FX_SELL'),
      reference: f.currency,
      volume: `${num(f.amount, 2)} ${f.currency}`,
      valueVnd: Math.round(f.vndAmount),
    };
    if (!f.isBuy) return { ...common, ...saleResult(tx.id, f.currency, f.amount, f.vndAmount, ctx) };
    const lot = lotResult(tx.id, f.currency, ctx);
    if (!lot) return null;
    return { ...common, ...lot };
  }

  if (tx.domestic) {
    const d = tx.domestic;
    return {
      ...withType('DOMESTIC_TRANSFER'),
      reference: d.transferType === 'CASH_TO_BANK' ? 'Nộp tiền mặt → CK' : 'Nhận CK → tiền mặt',
      volume: `${num(d.amount)} VND`,
      valueVnd: Math.round(d.amount),
      profitVnd: domesticTransferProfitVnd(d.fee),
      estimatedVnd: 0,
      status: 'DONE',
      basis: `Phí chuyển ${num(d.fee)}`,
    };
  }
  return null;
}

function centralBuyRow(c: CentralConversionLine, ctx: RowContext): ProfitRow | null {
  const lot = lotResult(c.id, c.currency, ctx);
  if (!lot) return null;
  return {
    id: c.id,
    transactionNo: c.voucherNo,
    type: 'FUND_FX_BUY',
    typeLabel: PROFIT_TX_TYPE_LABELS.FUND_FX_BUY,
    branchId: c.branch.id,
    branchCode: c.branch.code,
    branchName: c.branch.name,
    businessDate: dayKey(c.businessDate),
    createdAt: c.postedAt,
    customerName: null,
    createdBy: null,
    reference: c.currency,
    volume: `${num(c.amount, 2)} ${c.currency}`,
    valueVnd: Math.round(c.vndAmount),
    ...lot,
  };
}
