import { BadRequestException } from '@nestjs/common';
import type { CentralConversionLine, ProfitSources, ProfitSourceTx } from '../../../domain/repositories/reports.repository';
import { buildProfitReport, GetProfitReportUseCase } from './get-profit-report.use-case';
import { buildProfitReportModel } from './profit-report-model';

const A = { id: 'a', code: 'CN01', name: 'Chi nhánh A' };
const B = { id: 'b', code: 'CN02', name: 'Chi nhánh B' };
const HO = { id: 'ho', code: 'HO', name: 'Hội sở' };
let seq = 0;
const at = (date: string) => new Date(`${date}T${String(seq % 24).padStart(2, '0')}:00:00Z`);
const tx = (branch: typeof A, date: string, extra: Partial<ProfitSourceTx>): ProfitSourceTx => {
  seq += 1;
  return {
    id: `tx-${seq}`,
    transactionNo: `GD${seq}`,
    operationCode: 'WU',
    branch,
    businessDate: new Date(`${date}T00:00:00Z`),
    createdAt: at(date),
    customerName: null,
    ...extra,
  };
};
const wu = (branch: typeof A, date: string, w: Partial<NonNullable<ProfitSourceTx['wu']>>) => tx(branch, date, {
  operationCode: 'WU',
  wu: {
    mtcn: `MTCN${seq}`, wuUsdAmount: 1_000, wuVndAmount: 25_300_000, wuRate: 25_300, appliedRate: 25_250,
    receivedUsd: 0, receivedVnd: 25_250_000, deductionVnd: 0, paidCurrency: 'USD', payoutCurrency: 'VND', ...w,
  },
});
const fx = (branch: typeof A, date: string, isBuy: boolean, amount: number, rate: number, currency = 'USD') => tx(branch, date, {
  operationCode: 'FX',
  fx: { isBuy, currency, amount, rate, vndAmount: amount * rate, deductionVnd: 0 },
});
const central = (date: string, isBuy: boolean, amount: number, rate: number, currency = 'USD'): CentralConversionLine => {
  seq += 1;
  return {
    id: `qd-${seq}`, voucherNo: `QDA-${seq}`, branch: HO, businessDate: new Date(`${date}T00:00:00Z`),
    postedAt: at(date), isBuy, currency, amount, vndAmount: amount * rate,
  };
};
const PAID_BUY_HISTORY = [{ effectiveFrom: new Date('2026-12-01T00:00:00Z'), rate: 25_280 }];

describe('buildProfitReport — lãi = tiền về (quy VND lúc đổi) − tiền đưa khách', () => {
  // CN A: WU về 1,000 USD, đưa khách 25,250,000 → lô USD giá vốn 25,250
  const wuUsd = wu(A, '2026-12-10', {});
  // CN B: WU trả VND, khách nhận VND, khấu trừ 10,000 → chốt ngay +10,000 (khấu trừ là lãi)
  const wuVnd = wu(B, '2026-12-10', { paidCurrency: 'VND', receivedVnd: 25_290_000, deductionVnd: 10_000 });
  // CN B: mua 200 EUR giá 28,000
  const buyEur = fx(B, '2026-12-11', true, 200, 28_000, 'EUR');
  // Quỹ Chung bán 600 USD giá 25,350 → khớp FIFO vào lô WU của CN A
  const qdSell = central('2026-12-12', false, 600, 25_350);
  // Quỹ Chung bán 100 EUR giá 28,500 → giá QC bán EUR trong ngày
  const qdSellEur = central('2026-12-12', false, 100, 28_500, 'EUR');
  // CN B bán 100 EUR giá 29,000 → lãi = 100 × (29,000 − 28,500)
  const sellEur = fx(B, '2026-12-12', false, 100, 29_000, 'EUR');
  // CN A bán 100 USD giá 25,250 < giá paid mua 25,280 → lỗ 3,000; lô WU coi như đổi ở giá paid mua
  const sellUsd = fx(A, '2026-12-12', false, 100, 25_250);
  const domestic = tx(B, '2026-12-11', {
    operationCode: 'DOMESTIC_TRANSFER',
    domestic: { transferType: 'CASH_TO_BANK', amount: 10_000_000, fee: 20_000 },
  });

  const sources: ProfitSources = {
    transactions: [wuUsd, wuVnd, buyEur, domestic, sellEur, sellUsd],
    history: [wuUsd, wuVnd, buyEur, sellEur, sellUsd],
    centralConversions: [qdSell, qdSellEur],
    currentBuyRates: { USD: 25_300, EUR: 27_000 },
    paidBuyUsdRates: PAID_BUY_HISTORY,
  };
  const report = buildProfitReport(sources, { dateFrom: '2026-12-01', dateTo: '2026-12-31', branchIds: [] });
  const byId = new Map(report.rows.map((r) => [r.id, r]));

  it('WU về USD: chốt phần QC bán / bán tại quầy, phần còn lại tạm tính theo giá paid mua', () => {
    const row = byId.get(wuUsd.id)!;
    // 600 × (25,350 − 25,250) + 100 × (25,280 − 25,250) + 300 × (25,300 − 25,250) tạm tính
    expect(row.profitVnd).toBe(60_000 + 3_000 + 15_000);
    expect(row.estimatedVnd).toBe(15_000);
    expect(row.status).toBe('PARTIAL');
  });

  it('WU về VND chốt ngay gồm khấu trừ; chuyển tiền = phí', () => {
    expect(byId.get(wuVnd.id)).toMatchObject({ profitVnd: 10_000, status: 'DONE' });
    expect(byId.get(domestic.id)!.profitVnd).toBe(20_000);
  });

  it('bán ngoại tệ chốt lãi ngay trên GD bán', () => {
    // USD: số lượng × (giá bán − giá paid mua lúc bán)
    expect(byId.get(sellUsd.id)).toMatchObject({ profitVnd: -3_000, estimatedVnd: 0, status: 'DONE' });
    // Ngoại tệ khác: số lượng × (giá bán − giá QC bán trong ngày)
    expect(byId.get(sellEur.id)).toMatchObject({ profitVnd: 50_000, estimatedVnd: 0, status: 'DONE' });
    // Lô EUR: 100 QC bán + 100 bán tại quầy, đều theo giá QC bán 28,500
    expect(byId.get(buyEur.id)).toMatchObject({ profitVnd: 100_000, status: 'DONE' });
  });

  it('tổng hợp theo chi nhánh, loại, ngày và cảnh báo GD lỗ', () => {
    expect(report.totals).toMatchObject({
      count: 6, profitVnd: 78_000 + 10_000 + 100_000 + 20_000 + 50_000 - 3_000, estimatedVnd: 15_000,
      lossCount: 1, lossVnd: -3_000, pendingCount: 1, unknownCount: 0,
    });
    const a = report.byBranch.find((b) => b.branchId === 'a')!;
    expect(a.byType.WU).toBe(78_000);
    expect(a.byType.FX_SELL).toBe(-3_000);
    expect(report.byType.find((t) => t.type === 'FX_BUY')).toMatchObject({ count: 1, profitVnd: 100_000, lossCount: 0 });
    expect(report.byDay.map((d) => d.date)).toEqual(['2026-12-10', '2026-12-11', '2026-12-12']);
    expect(report.losses.map((r) => r.id)).toEqual([sellUsd.id]);
  });

  it('Quỹ Chung mua ngoại tệ hiện như 1 dòng khi lọc gồm Hội sở', () => {
    const qdBuy = central('2026-12-05', true, 100, 25_000);
    const r = buildProfitReport(
      { ...sources, transactions: [], centralConversions: [qdBuy, ...sources.centralConversions] },
      { dateFrom: '2026-12-01', dateTo: '2026-12-31', branchIds: ['ho'] },
    );
    // lô Quỹ Chung (mua 5/12) đứng trước lô WU (10/12) trong FIFO → bán 12/12 đổi hết 100 USD giá 25,350
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ type: 'FUND_FX_BUY', profitVnd: 35_000, status: 'DONE' });
  });

  it('mỗi dòng mang người tạo GD; phiếu Quỹ Chung không có người tạo', () => {
    const staff = { id: 'u-1', name: 'Lan' };
    const own = { ...domestic, id: 'tx-own', createdBy: staff };
    const qdBuy = central('2026-12-05', true, 100, 25_000);
    const r = buildProfitReport(
      { ...sources, transactions: [own], centralConversions: [qdBuy] },
      { dateFrom: '2026-12-01', dateTo: '2026-12-31', branchIds: [] },
    );
    expect(r.rows.find((row) => row.id === 'tx-own')!.createdBy).toEqual(staff);
    expect(r.rows.find((row) => row.type === 'FUND_FX_BUY')!.createdBy).toBeNull();
  });

  it('dựng được model Excel', () => {
    const model = buildProfitReportModel(report, 'Toàn hệ thống', '2026-12-13T00:00:00Z');
    expect(model.sheets.find((s) => s.name === 'Giao dịch lỗ')!.aoa).toHaveLength(2);
  });
});

describe('buildProfitReport — các trường hợp chờ giá / tính qua ngày sau', () => {
  const period = { dateFrom: '2026-12-01', dateTo: '2026-12-31', branchIds: [] };

  it('bán ngoại tệ khác khi QC chưa bán trong ngày → tạm tính theo giá mua hệ thống', () => {
    const buy = fx(B, '2026-12-11', true, 100, 28_000, 'EUR');
    const sell = fx(B, '2026-12-12', false, 100, 29_000, 'EUR');
    const r = buildProfitReport({
      transactions: [buy, sell], history: [buy, sell], centralConversions: [],
      currentBuyRates: { EUR: 27_500 },
    }, period);
    const rows = new Map(r.rows.map((row) => [row.id, row]));
    expect(rows.get(sell.id)).toMatchObject({ profitVnd: 150_000, estimatedVnd: 150_000, status: 'PENDING' });
    expect(rows.get(buy.id)).toMatchObject({ profitVnd: -50_000, estimatedVnd: -50_000, status: 'PENDING' });
  });

  it('QC bán nhiều hơn số thu về → phần vượt khớp tiếp với lô nhập ngày sau', () => {
    const qd = central('2026-12-01', false, 100, 25_400);
    const buy = fx(A, '2026-12-02', true, 100, 25_200);
    const r = buildProfitReport({
      transactions: [buy], history: [buy], centralConversions: [qd], currentBuyRates: { USD: 25_300 },
    }, period);
    expect(r.rows[0]).toMatchObject({ profitVnd: 20_000, estimatedVnd: 0, status: 'DONE' });
  });

  it('WU paid VND chi USD → chốt lãi phần USD trên chính GD đó', () => {
    // Về 25,300,000 VND; đưa khách 12,600,000 VND + 500 USD (giá paid mua 25,280)
    const lot = fx(A, '2026-12-09', true, 500, 25_200);
    const w = wu(A, '2026-12-10', { paidCurrency: 'VND', receivedUsd: 500, receivedVnd: 12_600_000 });
    const r = buildProfitReport({
      transactions: [w, lot], history: [lot, w], centralConversions: [],
      currentBuyRates: { USD: 25_300 }, paidBuyUsdRates: PAID_BUY_HISTORY,
    }, period);
    const rows = new Map(r.rows.map((row) => [row.id, row]));
    expect(rows.get(w.id)).toMatchObject({ profitVnd: 25_300_000 - 12_600_000 - 500 * 25_280, status: 'DONE' });
    expect(rows.get(lot.id)).toMatchObject({ profitVnd: 500 * (25_280 - 25_200), status: 'DONE' });
  });
});

describe('GetProfitReportUseCase', () => {
  const empty: ProfitSources = { transactions: [], history: [], centralConversions: [], currentBuyRates: {} };
  const repo = { profitSources: jest.fn().mockResolvedValue(empty) };
  const useCase = new GetProfitReportUseCase(repo as any);

  it('lọc ngày theo business date, dateTo bao gồm cả ngày cuối', async () => {
    await useCase.execute({ branchIds: ['a', 'b', 'a'], dateFrom: '2026-12-01', dateTo: '2026-12-31' });
    expect(repo.profitSources).toHaveBeenCalledWith({
      branchIds: ['a', 'b'],
      dateFrom: new Date('2026-12-01T00:00:00Z'),
      dateToExclusive: new Date('2027-01-01T00:00:00Z'),
    });
  });

  it('chặn khoảng ngày ngược và quá dài', async () => {
    await expect(useCase.execute({ dateFrom: '2026-12-10', dateTo: '2026-12-01' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(useCase.execute({ dateFrom: '2025-01-01', dateTo: '2026-12-31' })).rejects.toBeInstanceOf(BadRequestException);
  });
});
