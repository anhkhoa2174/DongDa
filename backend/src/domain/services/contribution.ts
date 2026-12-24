// Domain Service: Điểm tỷ lệ đóng góp (cá nhân, chi nhánh)
// Layer: Domain — thuần, không phụ thuộc framework
//
// Điểm của 1 GD trong kỳ = lợi nhuận GD ÷ tổng lợi nhuận toàn hệ thống trong kỳ × 100.
//   vd: GD lãi 35,000 khi tổng hệ thống tạm tính 6,000,000 → 0.58 điểm; GD duy nhất trong kỳ → 100 điểm.
// Điểm cá nhân trong kỳ = tổng điểm các GD người đó tạo (= LN cá nhân ÷ LN hệ thống × 100).
// Điểm chi nhánh trong kỳ = tổng điểm các GD tại chi nhánh (theo chi nhánh của GD, không theo
//   chi nhánh hiện tại của nhân viên).
// Kỳ ngày/tháng/năm đều TÍNH LẠI trên tổng của kỳ đó (không cộng điểm các ngày) → tổng điểm = 100.
//
// Lợi nhuận = đã chốt + tạm tính (theo Báo cáo lợi nhuận). Bỏ qua:
//   - GD chưa tạm tính được (profitVnd = null),
//   - dòng không có người tạo (phiếu Quỹ Chung mua ngoại tệ) — không thuộc cá nhân nào, không vào mẫu số.
// GD lỗ cho điểm âm. Tổng hệ thống ≤ 0 → không chấm được (score = null).

export interface ContributionInput {
  id: string;
  transactionNo: string;
  typeLabel: string;
  businessDate: string; // YYYY-MM-DD
  profitVnd: number | null;
  branch: { id: string; code: string; name: string };
  createdBy: { id: string; name: string } | null;
}

export interface ContributionTransaction {
  id: string;
  transactionNo: string;
  typeLabel: string;
  businessDate: string;
  userId: string;
  branchId: string;
  profitVnd: number;
  score: number | null;
}

export interface ContributionIndividual {
  userId: string;
  name: string;
  branches: Array<{ id: string; code: string; name: string }>;
  count: number;
  profitVnd: number;
  score: number | null;
}

export interface ContributionBranch {
  branchId: string;
  branchCode: string;
  branchName: string;
  count: number;
  memberCount: number;
  profitVnd: number;
  score: number | null;
}

export interface ContributionResult {
  systemProfitVnd: number; // mẫu số
  scorable: boolean; // false khi tổng hệ thống ≤ 0
  transactions: ContributionTransaction[];
  individuals: ContributionIndividual[]; // điểm giảm dần
  branches: ContributionBranch[]; // điểm giảm dần
}

const byScoreDesc = (a: { score: number | null; profitVnd: number }, b: { score: number | null; profitVnd: number }) =>
  (b.score ?? 0) - (a.score ?? 0) || b.profitVnd - a.profitVnd;

export function computeContribution(rows: ContributionInput[]): ContributionResult {
  const counted = rows.filter(
    (row): row is ContributionInput & { profitVnd: number; createdBy: { id: string; name: string } } =>
      row.profitVnd != null && row.createdBy != null,
  );
  const systemProfitVnd = counted.reduce((sum, row) => sum + row.profitVnd, 0);
  const scorable = systemProfitVnd > 0;
  const scoreOf = (profitVnd: number) => (scorable ? (profitVnd / systemProfitVnd) * 100 : null);

  const individuals = new Map<string, ContributionIndividual>();
  const branches = new Map<string, ContributionBranch & { members: Set<string> }>();
  for (const row of counted) {
    const person = individuals.get(row.createdBy.id) ?? {
      userId: row.createdBy.id,
      name: row.createdBy.name,
      branches: [],
      count: 0,
      profitVnd: 0,
      score: null,
    };
    person.count += 1;
    person.profitVnd += row.profitVnd;
    if (!person.branches.some((b) => b.id === row.branch.id)) person.branches.push({ ...row.branch });
    individuals.set(person.userId, person);

    const branch = branches.get(row.branch.id) ?? {
      branchId: row.branch.id,
      branchCode: row.branch.code,
      branchName: row.branch.name,
      count: 0,
      memberCount: 0,
      profitVnd: 0,
      score: null,
      members: new Set<string>(),
    };
    branch.count += 1;
    branch.profitVnd += row.profitVnd;
    branch.members.add(row.createdBy.id);
    branches.set(branch.branchId, branch);
  }

  return {
    systemProfitVnd,
    scorable,
    transactions: counted.map((row) => ({
      id: row.id,
      transactionNo: row.transactionNo,
      typeLabel: row.typeLabel,
      businessDate: row.businessDate,
      userId: row.createdBy.id,
      branchId: row.branch.id,
      profitVnd: row.profitVnd,
      score: scoreOf(row.profitVnd),
    })),
    individuals: [...individuals.values()]
      .map((person) => ({ ...person, score: scoreOf(person.profitVnd) }))
      .sort(byScoreDesc),
    branches: [...branches.values()]
      .map(({ members, ...branch }) => ({ ...branch, memberCount: members.size, score: scoreOf(branch.profitVnd) }))
      .sort(byScoreDesc),
  };
}
