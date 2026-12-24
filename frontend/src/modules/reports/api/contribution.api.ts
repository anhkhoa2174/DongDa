import { httpClient } from '@/shared/api/httpClient';

// Điểm tỷ lệ đóng góp = lợi nhuận ÷ tổng lợi nhuận toàn hệ thống trong kỳ × 100.
export type ContributionPeriod = 'day' | 'month' | 'year';

export interface ContributionParams {
  period: ContributionPeriod;
  date: string; // YYYY-MM-DD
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

export interface ContributionReportDto {
  period: ContributionPeriod;
  dateFrom: string;
  dateTo: string;
  systemProfitVnd: number;
  scorable: boolean;
  transactions: ContributionTransaction[];
  individuals: ContributionIndividual[];
  branches: ContributionBranch[];
}

export const contributionApi = {
  // Chỉ Admin — backend trả 403 với vai trò khác.
  get: (params: ContributionParams) =>
    httpClient.get<ContributionReportDto>('/reports/contribution', { params }).then((r) => r.data),
};

export function formatContributionScore(score: number | null | undefined) {
  if (score == null) return '—';
  return score.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
