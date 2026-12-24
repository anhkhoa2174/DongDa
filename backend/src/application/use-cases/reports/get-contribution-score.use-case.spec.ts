import { BadRequestException } from '@nestjs/common';
import type { ProfitSources, ProfitSourceTx } from '../../../domain/repositories/reports.repository';
import { contributionPeriodRange, GetContributionScoreUseCase } from './get-contribution-score.use-case';

const A = { id: 'a', code: 'CN01', name: 'Chi nhánh A' };
const B = { id: 'b', code: 'CN02', name: 'Chi nhánh B' };
const C = { id: 'c', code: 'CN03', name: 'Chi nhánh C' };
let seq = 0;
// Chuyển tiền nội địa: lãi = phí → dễ dựng số liệu.
const transfer = (branch: typeof A, user: { id: string; name: string }, fee: number): ProfitSourceTx => {
  seq += 1;
  return {
    id: `tx-${seq}`, transactionNo: `GD${seq}`, operationCode: 'DOMESTIC_TRANSFER', branch,
    businessDate: new Date('2026-12-10T00:00:00Z'), createdAt: new Date('2026-12-10T03:00:00Z'),
    customerName: null, createdBy: user,
    domestic: { transferType: 'CASH_TO_BANK', amount: 10_000_000, fee },
  };
};
const lan = { id: 'u-lan', name: 'Lan' };
const minh = { id: 'u-minh', name: 'Minh' };

function makeUseCase(transactions: ProfitSourceTx[]) {
  const sources: ProfitSources = { transactions, history: [], centralConversions: [], currentBuyRates: {} };
  const repo = { profitSources: jest.fn().mockResolvedValue(sources) };
  return { useCase: new GetContributionScoreUseCase(repo as any), repo };
}

describe('contributionPeriodRange', () => {
  it('ngày / tháng / năm theo ngày tham chiếu, dateTo gồm cả ngày cuối', () => {
    expect(contributionPeriodRange('day', '2026-12-10')).toEqual({ period: 'day', dateFrom: '2026-12-10', dateTo: '2026-12-10' });
    expect(contributionPeriodRange('month', '2026-02-10')).toEqual({ period: 'month', dateFrom: '2026-02-01', dateTo: '2026-02-28' });
    expect(contributionPeriodRange('year', '2026-12-10')).toEqual({ period: 'year', dateFrom: '2026-01-01', dateTo: '2026-12-31' });
  });

  it('không truyền ngày → hôm nay theo giờ Việt Nam', () => {
    // 2026-12-10 18:30 UTC = 2026-12-11 01:30 giờ VN
    expect(contributionPeriodRange('day', undefined, new Date('2026-12-10T18:30:00Z')).dateFrom).toBe('2026-12-11');
  });

  it('chặn ngày sai', () => {
    expect(() => contributionPeriodRange('day', '2026-13-45')).toThrow(BadRequestException);
  });
});

describe('GetContributionScoreUseCase', () => {
  const txs = [transfer(A, lan, 300_000), transfer(A, minh, 200_000), transfer(B, lan, 500_000)];

  it('lấy nguồn lợi nhuận toàn hệ thống đúng kỳ và chấm điểm cá nhân, chi nhánh', async () => {
    const { useCase, repo } = makeUseCase(txs);
    const r = await useCase.execute({ period: 'month', date: '2026-12-10' });
    expect(repo.profitSources).toHaveBeenCalledWith({
      branchIds: [],
      dateFrom: new Date('2026-12-01T00:00:00Z'),
      dateToExclusive: new Date('2027-01-01T00:00:00Z'),
    });
    expect(r).toMatchObject({ period: 'month', dateFrom: '2026-12-01', dateTo: '2026-12-31', systemProfitVnd: 1_000_000 });
    expect(r.individuals.map((p) => [p.userId, p.score])).toEqual([['u-lan', 80], ['u-minh', 20]]);
    expect(r.branches.map((b) => [b.branchId, b.score])).toEqual([['a', 50], ['b', 50]]);
  });

  it('cache theo kỳ: gọi lại trong 60 giây không đọc DB lần nữa', async () => {
    const { useCase, repo } = makeUseCase(txs);
    await useCase.execute({ period: 'day', date: '2026-12-10' });
    await useCase.branchScore('a', { period: 'day', date: '2026-12-10' });
    expect(repo.profitSources).toHaveBeenCalledTimes(1);
    await useCase.execute({ period: 'month', date: '2026-12-10' });
    expect(repo.profitSources).toHaveBeenCalledTimes(2);
  });

  it('điểm chi nhánh chỉ có điểm/hạng, không lộ cá nhân hay tổng lợi nhuận hệ thống', async () => {
    const { useCase } = makeUseCase([...txs, transfer(B, minh, 1_000_000)]);
    const score = await useCase.branchScore('a', { period: 'day', date: '2026-12-10' });
    expect(score).toEqual({
      period: 'day', dateFrom: '2026-12-10', dateTo: '2026-12-10', branchId: 'a',
      scorable: true, score: 25, transactionCount: 2, memberCount: 2, rank: 2, branchCount: 2,
    });
    expect(score).not.toHaveProperty('individuals');
    expect(score).not.toHaveProperty('systemProfitVnd');
  });

  it('chi nhánh chưa có GD trong kỳ → 0 điểm, chưa xếp hạng', async () => {
    const { useCase } = makeUseCase(txs);
    expect(await useCase.branchScore(C.id, { period: 'day', date: '2026-12-10' })).toMatchObject({
      score: 0, transactionCount: 0, rank: null, branchCount: 2,
    });
  });
});
