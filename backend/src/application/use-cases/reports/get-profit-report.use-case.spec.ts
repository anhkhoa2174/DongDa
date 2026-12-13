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
const central = (date: string, isBuy: boolean, amount: number, rate: number): CentralConversionLine => {
  seq += 1;
  return {
    id: `qd-${seq}`, voucherNo: `QDA-${seq}`, branch: HO, businessDate: new Date(`${date}T00:00:00Z`),
    postedAt: at(date), isBuy, currency: 'USD', amount, vndAmount: amount * rate,
  };
};

describe('buildProfitReport — lãi = tiền về (quy VND lúc đổi) − tiền đưa khách', () => {
  // CN A: WU về 1,000 USD, đưa khách 25,250,000 → giá vốn 25,250
  const wuUsd = wu(A, '2026-12-10', {});
  // CN B: WU trả VND, khách nhận VND, khấu trừ 10,000 → chốt ngay +10,000
  const wuVnd = wu(B, '2026-12-10', { paidCurrency: 'VND', receivedVnd: 25_290_000, deductionVnd: 10_000 });
  // CN B: mua 200 EUR giá 28,000
  const buyEur = fx(B, '2026-12-11', true, 200, 28_000, 'EUR');
  // Quỹ Chung bán 600 USD giá 25,350 → khớp FIFO vào lô WU của CN A
  const qdSell = central('2026-12-12', false, 600, 25_350);
  // CN B bán 200 EUR giá 27,500 → lỗ lô EUR
  const sellEur = fx(B, '2026-12-12', false, 200, 27_500, 'EUR');
  // Sau kỳ: CN A bán tại quầy 100 USD giá 25,400 → vẫn ghi lãi về lô WU (GD trong kỳ)
  const sellAfter = fx(A, '2027-01-05', false, 100, 25_400);
  const domestic = tx(B, '2026-12-11', {
    operationCode: 'DOMESTIC_TRANSFER',
    domestic: { transferType: 'CASH_TO_BANK', amount: 10_000_000, fee: 20_000 },
  });

  const sources: ProfitSources = {
    transactions: [wuUsd, wuVnd, buyEur, domestic, sellEur],
    history: [wuUsd, wuVnd, buyEur, sellEur, sellAfter],
    centralConversions: [qdSell],
    currentBuyRates: { USD: 25_300 },
  };
  const report = buildProfitReport(sources, { dateFrom: '2026-12-01', dateTo: '2026-12-31', branchIds: [] });
  const byId = new Map(report.rows.map((r) => [r.id, r]));

  it('WU về USD: chốt phần đã đổi, phần còn lại tạm tính', () => {
    const row = byId.get(wuUsd.id)!;
    // 600 × (25,350 − 25,250) + 100 × (25,400 − 25,250) + 300 × (25,300 − 25,250) tạm tính
    expect(row.profitVnd).toBe(60_000 + 15_000 + 15_000);
    expect(row.estimatedVnd).toBe(15_000);
    expect(row.status).toBe('PARTIAL');
  });

  it('WU về VND chốt ngay; bán ngoại tệ là lần đổi, lãi ghi về GD mua', () => {
    expect(byId.get(wuVnd.id)).toMatchObject({ profitVnd: 10_000, status: 'DONE' });
    expect(byId.get(buyEur.id)).toMatchObject({ profitVnd: -100_000, status: 'DONE' });
    expect(byId.get(sellEur.id)).toMatchObject({ profitVnd: 0, status: 'CONVERSION' });
    expect(byId.get(domestic.id)!.profitVnd).toBe(20_000);
  });

  it('tổng hợp theo chi nhánh, loại, ngày và cảnh báo GD lỗ', () => {
    expect(report.totals).toMatchObject({
      count: 5, profitVnd: 90_000 + 10_000 - 100_000 + 20_000, estimatedVnd: 15_000,
      lossCount: 1, lossVnd: -100_000, pendingCount: 1, unknownCount: 0,
    });
    const a = report.byBranch.find((b) => b.branchId === 'a')!;
    expect(a.byType.WU).toBe(90_000);
    expect(report.byType.find((t) => t.type === 'FX_BUY')).toMatchObject({ count: 1, profitVnd: -100_000, lossCount: 1 });
    expect(report.byDay.map((d) => d.date)).toEqual(['2026-12-10', '2026-12-11', '2026-12-12']);
    expect(report.losses.map((r) => r.id)).toEqual([buyEur.id]);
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

  it('dựng được model Excel', () => {
    const model = buildProfitReportModel(report, 'Toàn hệ thống', '2026-12-13T00:00:00Z');
    expect(model.sheets.find((s) => s.name === 'Giao dịch lỗ')!.aoa).toHaveLength(2);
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
