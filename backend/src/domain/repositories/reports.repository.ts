// Repository Interface: Báo cáo (Port) — thống kê giao dịch WU/MG/FX
// Layer: Domain

export interface ProviderStat {
  count: number;
  totalUsd: number;
  totalVnd: number;
  transactionValueVnd: number;
  debtGeneratedUsd: number;
  debtGeneratedVnd: number;
}

export interface FxStat {
  buyCount: number;
  sellCount: number;
  buyVnd: number;
  sellVnd: number;
}

export interface TxStats {
  wu: ProviderStat;
  mg: ProviderStat;
  fx: FxStat;
}

// ---- Sổ theo dõi thu chi hằng ngày (theo mẫu Excel sổ quỹ chi nhánh) ----
// Mỗi dòng = 1 bút toán POSTED chạm sổ tiền mặt VND/USD của chi nhánh; tồn chạy dần.
export type CashBookRowKind =
  | 'WU' | 'MG' | 'FX' | 'DOMESTIC_TRANSFER'
  | 'FUND_IN' | 'FUND_OUT'      // tiếp quỹ nhận / gửi đi
  | 'CASH_IN' | 'CASH_OUT'      // phiếu thu / phiếu chi
  | 'DEBT_SETTLEMENT'           // công nợ về bằng tiền mặt
  | 'REVERSAL'                  // bút toán đảo (hủy/điều chỉnh)
  | 'OTHER';

export interface CashBookRow {
  time: Date;              // posted_at
  kind: CashBookRowKind;
  code: string;            // MTCN / Reference / số phiếu
  name: string;            // tên khách / nguồn tiền / đối tác
  description: string;
  inUsd: number;
  inVnd: number;
  outUsd: number;
  outVnd: number;
  balanceUsd: number;      // tồn sau dòng này
  balanceVnd: number;
}

export interface CashBookDay {
  date: string;            // YYYY-MM-DD
  openingUsd: number;
  openingVnd: number;
  rows: CashBookRow[];
  totalInUsd: number;
  totalInVnd: number;
  totalOutUsd: number;
  totalOutVnd: number;
  closingUsd: number;
  closingVnd: number;
}

export interface CashBook {
  branch: { id: string; code: string; name: string; address?: string | null };
  dateFrom: string;
  dateTo: string;
  days: CashBookDay[];
}

export interface ReportFilter {
  branchId?: string;
  dateFrom?: Date;
  dateToExclusive?: Date;
}

export interface DashboardOperations {
  businessDate: Date;
  transactionCount: number;
  transactionValueVnd: number;
  sourceCounts: { wu: number; mg: number; fx: number; domestic: number };
  pendingVarianceCount: number;
  majorVarianceCount: number;
  minorVarianceCount: number;
  openBranchCount: number;
  totalBranchCount: number;
  closedBranches: string[];
}

export interface CompanyDashboard {
  businessDate: Date;
  overview: {
    totalCapitalVnd: number;
    cashVnd: number;
    cashUsd: number;
    cashValueVnd: number;
    fundAValueVnd: number;
    bankValueVnd: number;
    debtValueVnd: number;
    changePercent: number | null;
    changeValueVnd: number | null;
    capitalTrend: Array<{ date: string; valueVnd: number }>;
  };
  operations: DashboardOperations;
  transactionValueTrend: Array<{ date: string; label: string; valueVnd: number }>;
  transactionMix: Array<{ source: 'WU' | 'MG' | 'FX' | 'DOMESTIC'; count: number }>;
  branches: Array<{
    id: string;
    code: string;
    name: string;
    manager: string | null;
    shiftStatus: 'open' | 'closed';
    vndBalance: number;
    usdBalance: number;
    todayTransactions: number;
    transactionValueTodayVnd: number;
    discrepancy: 'matched' | 'warning' | 'danger' | 'none';
    discrepancyValueVnd: number;
    riskLevel: 'normal' | 'watch' | 'risk';
  }>;
  activeRates: Array<{
    id: string;
    rateType: string;
    provider: string | null;
    fromCurrency: string;
    toCurrency: string;
    rate: number;
    buyRate: number | null;
    sellRate: number | null;
    margin: number;
    effectiveFrom: Date;
    approvedAt: Date | null;
  }>;
  ratesUpdatedAt: Date | null;
}

// ---- Báo cáo lợi nhuận: dữ liệu thô, use-case tự tính lãi (domain/services/profit.ts) ----
export interface ProfitSourceTx {
  id: string;
  transactionNo: string;
  operationCode: 'WU' | 'MG' | 'FX' | 'DOMESTIC_TRANSFER';
  branch: { id: string; code: string; name: string };
  businessDate: Date;
  createdAt: Date;
  customerName: string | null;
  // Người tạo GD — dùng chấm điểm tỷ lệ đóng góp cá nhân.
  createdBy?: { id: string; name: string };
  wu?: {
    mtcn: string;
    wuUsdAmount: number;
    wuVndAmount: number;
    wuRate: number;
    appliedRate: number;
    receivedUsd: number;
    receivedVnd: number;
    deductionVnd: number;
    paidCurrency: 'USD' | 'VND';
    payoutCurrency: 'USD' | 'VND';
  };
  mg?: {
    referenceNo: string;
    mgUsdAmount: number;
    mgVndAmount: number;
    systemRate: number;
    appliedRate: number;
    receivedUsd: number;
    receivedVnd: number;
    deductionVnd: number;
    paidCurrency: 'USD' | 'VND';
    payoutCurrency: 'USD' | 'VND';
  };
  fx?: {
    isBuy: boolean;
    currency: string;
    amount: number;
    rate: number;
    vndAmount: number;
    deductionVnd: number;
  };
  domestic?: {
    transferType: string;
    amount: number;
    fee: number;
  };
}

// Phiếu quy đổi Quỹ Chung (Hội sở) — mỗi dòng ngoại tệ của phiếu.
export interface CentralConversionLine {
  id: string;
  voucherNo: string;
  branch: { id: string; code: string; name: string };
  businessDate: Date;
  postedAt: Date;
  isBuy: boolean; // true = Quỹ Chung mua ngoại tệ (nhập lô), false = bán (đổi ra VND)
  currency: string;
  amount: number;
  vndAmount: number; // VND thực chi / thực thu (sau khấu trừ)
}

export interface ProfitSources {
  // GD WU/MG/FX/chuyển tiền COMPLETED trong kỳ, đúng chi nhánh lọc.
  transactions: ProfitSourceTx[];
  // Toàn bộ GD WU/MG/FX COMPLETED (mọi chi nhánh, mọi thời điểm) — dựng lô ngoại tệ và các lần đổi.
  history: ProfitSourceTx[];
  // Toàn bộ phiếu quy đổi Quỹ Chung đã POSTED.
  centralConversions: CentralConversionLine[];
  // Tỷ giá tạm tính phần ngoại tệ chưa đổi: USD = giá paid mua (PAID_BUY), khác = giá mua hệ thống (FX_BUY).
  currentBuyRates: Record<string, number>;
  // Lịch sử giá paid mua USD đã duyệt (mới nhất trước) — chốt lãi bán USD theo giá paid mua lúc bán.
  paidBuyUsdRates?: Array<{ effectiveFrom: Date; rate: number }>;
}

export interface ProfitFilter {
  branchIds?: string[];
  dateFrom: Date;
  dateToExclusive: Date;
}

export interface IReportsRepository {
  profitSources(filter: ProfitFilter): Promise<ProfitSources>;
  // Sổ thu chi hằng ngày của 1 chi nhánh trong khoảng ngày (mỗi ngày 1 nhóm, tồn chạy dần).
  dailyCashBook(branchId: string, dateFrom: Date, dateToExclusive: Date): Promise<CashBook>;
  txStats(filter?: ReportFilter): Promise<TxStats>;
  dashboardOperations(businessDate: Date): Promise<DashboardOperations>;
  companyDashboard(businessDate: Date): Promise<CompanyDashboard>;
}
