import { httpClient } from '@/shared/api/httpClient';

export type ProfitTxType = 'WU' | 'MG' | 'FX_BUY' | 'FX_SELL' | 'DOMESTIC_TRANSFER' | 'FUND_FX_BUY';
// DONE: đã chốt · PARTIAL: đổi một phần · PENDING: chờ đổi (tạm tính) · CONVERSION: lần đổi ra VND
export type ProfitStatus = 'DONE' | 'PARTIAL' | 'PENDING' | 'CONVERSION';

export interface ProfitGroup {
  count: number;
  profitVnd: number;
  estimatedVnd: number;
  lossCount: number;
  lossVnd: number;
  valueVnd: number;
}

export interface ProfitRow {
  id: string;
  transactionNo: string;
  type: ProfitTxType;
  typeLabel: string;
  branchId: string;
  branchCode: string;
  branchName: string;
  businessDate: string;
  createdAt: string;
  customerName: string | null;
  reference: string;
  volume: string;
  valueVnd: number;
  profitVnd: number | null;
  estimatedVnd: number;
  status: ProfitStatus;
  basis: string;
}

export interface ProfitReportDto {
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

export interface ProfitReportParams {
  branchIds: string[];
  dateFrom: string;
  dateTo: string;
}

// branchIds gửi dạng "a,b" (backend tách chuỗi); rỗng = toàn hệ thống.
const toQuery = (params: ProfitReportParams) => ({
  dateFrom: params.dateFrom,
  dateTo: params.dateTo,
  ...(params.branchIds.length ? { branchIds: params.branchIds.join(',') } : {}),
});

export const profitApi = {
  get: (params: ProfitReportParams) =>
    httpClient.get<ProfitReportDto>('/reports/profit', { params: toQuery(params) }).then((r) => r.data),
  exportExcel: async (params: ProfitReportParams) => {
    const response = await httpClient.get('/reports/profit/export', { params: toQuery(params), responseType: 'blob' });
    const disposition = String(response.headers['content-disposition'] ?? '');
    const fileName = /filename="?([^"]+)"?/.exec(disposition)?.[1] ?? 'loi-nhuan.xlsx';
    const url = URL.createObjectURL(response.data as Blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    return { fileName };
  },
};
