import { computeContribution, type ContributionInput } from './contribution';

const A = { id: 'a', code: 'CN01', name: 'Chi nhánh A' };
const B = { id: 'b', code: 'CN02', name: 'Chi nhánh B' };
const HO = { id: 'ho', code: 'HO', name: 'Hội sở' };
const lan = { id: 'u-lan', name: 'Lan' };
const minh = { id: 'u-minh', name: 'Minh' };
let seq = 0;
const row = (branch: typeof A, createdBy: typeof lan | null, profitVnd: number | null): ContributionInput => {
  seq += 1;
  return { id: `tx-${seq}`, transactionNo: `GD${seq}`, typeLabel: 'Chuyển tiền', businessDate: '2026-12-10', branch, createdBy, profitVnd };
};

describe('computeContribution — điểm = LN GD ÷ LN toàn hệ thống × 100', () => {
  it('GD duy nhất trong kỳ chiếm 100 điểm', () => {
    const r = computeContribution([row(A, lan, 35_000)]);
    expect(r.systemProfitVnd).toBe(35_000);
    expect(r.transactions[0].score).toBe(100);
    expect(r.individuals[0]).toMatchObject({ userId: 'u-lan', score: 100 });
    expect(r.branches[0]).toMatchObject({ branchId: 'a', score: 100 });
  });

  it('cùng GD khi tổng hệ thống lên 6,000,000 → 0.58 điểm', () => {
    const tx = row(A, lan, 35_000);
    const r = computeContribution([tx, row(B, minh, 5_965_000)]);
    const score = r.transactions.find((t) => t.id === tx.id)!.score!;
    expect(score).toBeCloseTo(0.583, 3);
    expect(score.toFixed(2)).toBe('0.58');
  });

  it('cá nhân = tổng điểm GD; chi nhánh = tổng theo chi nhánh của GD; tổng điểm = 100', () => {
    const r = computeContribution([
      row(A, lan, 300_000),
      row(A, lan, 100_000),
      row(A, minh, 200_000),
      // Lan làm thêm 1 GD ở CN B → tính cho CN B
      row(B, lan, 400_000),
    ]);
    expect(r.systemProfitVnd).toBe(1_000_000);
    const lanScore = r.individuals.find((p) => p.userId === 'u-lan')!;
    expect(lanScore).toMatchObject({ count: 3, profitVnd: 800_000, score: 80 });
    expect(lanScore.branches.map((b) => b.code)).toEqual(['CN01', 'CN02']);
    expect(r.individuals.map((p) => p.userId)).toEqual(['u-lan', 'u-minh']);
    expect(r.branches).toEqual([
      expect.objectContaining({ branchId: 'a', count: 3, memberCount: 2, profitVnd: 600_000, score: 60 }),
      expect.objectContaining({ branchId: 'b', count: 1, memberCount: 1, profitVnd: 400_000, score: 40 }),
    ]);
    const sum = (xs: Array<{ score: number | null }>) => xs.reduce((s, x) => s + (x.score ?? 0), 0);
    expect(sum(r.individuals)).toBeCloseTo(100);
    expect(sum(r.branches)).toBeCloseTo(100);
    expect(sum(r.transactions)).toBeCloseTo(100);
  });

  it('GD lỗ cho điểm âm', () => {
    const loss = row(A, minh, -50_000);
    const r = computeContribution([row(A, lan, 550_000), loss]);
    expect(r.transactions.find((t) => t.id === loss.id)!.score).toBe(-10);
    expect(r.individuals.find((p) => p.userId === 'u-minh')!.score).toBe(-10);
  });

  it('bỏ GD chưa tạm tính được và phiếu Quỹ Chung (không người tạo) khỏi tử và mẫu số', () => {
    const r = computeContribution([row(A, lan, 100_000), row(A, minh, null), row(HO, null, 900_000)]);
    expect(r.systemProfitVnd).toBe(100_000);
    expect(r.transactions).toHaveLength(1);
    expect(r.individuals.map((p) => p.userId)).toEqual(['u-lan']);
    expect(r.branches.map((b) => b.branchId)).toEqual(['a']);
  });

  it('tổng hệ thống ≤ 0 → không chấm điểm', () => {
    const r = computeContribution([row(A, lan, 100_000), row(B, minh, -150_000)]);
    expect(r.scorable).toBe(false);
    expect(r.individuals.every((p) => p.score === null)).toBe(true);
    expect(r.branches.every((b) => b.score === null)).toBe(true);
    expect(computeContribution([])).toMatchObject({ systemProfitVnd: 0, scorable: false, individuals: [], branches: [] });
  });
});
