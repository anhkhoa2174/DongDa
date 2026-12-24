// Use Case: Điểm tỷ lệ đóng góp — cá nhân (chỉ Admin) và chi nhánh, theo ngày/tháng/năm
// Layer: Application — lấy dòng lợi nhuận từ Báo cáo lợi nhuận, chấm điểm ở domain/services/contribution.ts
//
// Điểm tính lúc xem (không lưu DB) vì lợi nhuận tạm tính thay đổi khi Quỹ Chung bán / tỷ giá đổi.
// Mỗi lần tính phải dựng lại toàn bộ lô ngoại tệ → cache ngắn theo (kỳ, ngày bắt đầu).

import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { IReportsRepository } from '../../../domain/repositories/reports.repository';
import { computeContribution, ContributionResult } from '../../../domain/services/contribution';
import { buildProfitReport } from './get-profit-report.use-case';

export type ContributionPeriod = 'day' | 'month' | 'year';

export interface ContributionPeriodRange {
  period: ContributionPeriod;
  dateFrom: string; // YYYY-MM-DD
  dateTo: string; // YYYY-MM-DD, gồm cả ngày cuối
}

export type ContributionReport = ContributionPeriodRange & ContributionResult;

// Chỉ điểm của 1 chi nhánh — không lộ dữ liệu cá nhân, không lộ tổng lợi nhuận hệ thống.
export interface BranchContributionScore extends ContributionPeriodRange {
  branchId: string;
  scorable: boolean;
  score: number | null;
  transactionCount: number;
  memberCount: number;
  rank: number | null; // hạng trong các chi nhánh có điểm (1 = cao nhất)
  branchCount: number;
}

const CACHE_TTL_MS = 60_000;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

// Ngày hôm nay theo giờ Việt Nam (ngày nghiệp vụ).
function todayVn(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(now);
}

export function contributionPeriodRange(period: ContributionPeriod, date: string | undefined, now = new Date()): ContributionPeriodRange {
  const anchor = new Date(`${date ?? todayVn(now)}T00:00:00.000Z`);
  if (Number.isNaN(anchor.getTime())) throw new BadRequestException('Ngày không hợp lệ');
  const y = anchor.getUTCFullYear();
  const m = anchor.getUTCMonth();
  const d = anchor.getUTCDate();
  const [from, toExclusive] = period === 'year'
    ? [new Date(Date.UTC(y, 0, 1)), new Date(Date.UTC(y + 1, 0, 1))]
    : period === 'month'
      ? [new Date(Date.UTC(y, m, 1)), new Date(Date.UTC(y, m + 1, 1))]
      : [new Date(Date.UTC(y, m, d)), new Date(Date.UTC(y, m, d + 1))];
  const to = new Date(toExclusive.getTime() - 86_400_000);
  return { period, dateFrom: ymd(from), dateTo: ymd(to) };
}

@Injectable()
export class GetContributionScoreUseCase {
  private readonly cache = new Map<string, { at: number; value: ContributionReport }>();

  constructor(@Inject('IReportsRepository') private readonly reports: IReportsRepository) {}

  // Toàn bộ: cá nhân + chi nhánh + điểm từng GD. Chỉ dành cho Admin (controller enforce).
  async execute(input: { period?: ContributionPeriod; date?: string }): Promise<ContributionReport> {
    const range = contributionPeriodRange(input.period ?? 'day', input.date);
    const key = `${range.period}|${range.dateFrom}`;
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;

    const dateFrom = new Date(`${range.dateFrom}T00:00:00.000Z`);
    const dateToExclusive = new Date(`${range.dateTo}T00:00:00.000Z`);
    dateToExclusive.setUTCDate(dateToExclusive.getUTCDate() + 1);
    const sources = await this.reports.profitSources({ branchIds: [], dateFrom, dateToExclusive });
    const profit = buildProfitReport(sources, { dateFrom: range.dateFrom, dateTo: range.dateTo, branchIds: [] });
    const value: ContributionReport = {
      ...range,
      ...computeContribution(profit.rows.map((row) => ({
        id: row.id,
        transactionNo: row.transactionNo,
        typeLabel: row.typeLabel,
        businessDate: row.businessDate,
        profitVnd: row.profitVnd,
        branch: { id: row.branchId, code: row.branchCode, name: row.branchName },
        createdBy: row.createdBy,
      }))),
    };

    this.evictExpired();
    this.cache.set(key, { at: Date.now(), value });
    return value;
  }

  async branchScore(branchId: string, input: { period?: ContributionPeriod; date?: string }): Promise<BranchContributionScore> {
    const report = await this.execute(input);
    const ranked = report.branches.filter((b) => b.score != null);
    const index = ranked.findIndex((b) => b.branchId === branchId);
    const branch = report.branches.find((b) => b.branchId === branchId);
    return {
      period: report.period,
      dateFrom: report.dateFrom,
      dateTo: report.dateTo,
      branchId,
      scorable: report.scorable,
      score: branch?.score ?? (report.scorable ? 0 : null),
      transactionCount: branch?.count ?? 0,
      memberCount: branch?.memberCount ?? 0,
      rank: index >= 0 ? index + 1 : null,
      branchCount: ranked.length,
    };
  }

  private evictExpired() {
    const now = Date.now();
    for (const [key, entry] of this.cache) {
      if (now - entry.at >= CACHE_TTL_MS) this.cache.delete(key);
    }
  }
}
