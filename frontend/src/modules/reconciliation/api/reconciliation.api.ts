import { httpClient } from '@/shared/api/httpClient';

export interface ReconRunDto {
  id: string;
  runNo: string;
  provider: string;
  scope: 'COMPANY' | 'BRANCH';
  branchId: string | null;
  branchCode: string | null;
  currencyCode: string;
  businessDate: string;
  dateFrom: string;
  dateTo: string;
  status: string;
  stage: 'BRANCH' | 'FINAL';
  systemTotal: number;
  journalTotal: number;
  varianceTotal: number;
  matchRate: number;
  matchedCount: number;
  totalCount: number;
  reconciledDebtCount?: number;
  createdAt: string;
  submittedAt?: string | null;
  branchName?: string | null;
  canCancel?: boolean;
  cancelledAt?: string | null;
  cancelledByUserId?: string | null;
  cancellationReason?: string | null;
}

export interface ReconItemDto {
  status: string;
  code: string;
  transactionId?: string | null;
  branchId?: string | null;
  branchName?: string | null;
  branchCode?: string | null;
  systemAmount: number;
  journalAmount: number;
  varianceAmount: number;
  customerName?: string | null;
  note?: string;
  previousMatchRunId?: string;
  debtStatus?: string | null;
}

export interface JournalRowInput {
  code: string;
  amount: number;
  currencyCode: 'USD' | 'VND';
  branchId?: string;
  customerName?: string;
}

export interface RunReconInput {
  provider: string;
  dateFrom: string;
  dateTo: string;
  branchId?: string;
  currencyCode?: 'USD' | 'VND';
  rows: JournalRowInput[];
}

export interface ParsedJournalRow {
  rowNo: number;
  code: string;
  amount: number;
  currencyCode: 'USD' | 'VND';
  customerName?: string;
}

export interface ParseJournalResult {
  provider: 'WU' | 'MG';
  fileName: string;
  detectedColumns: Record<string, number>;
  rows: ParsedJournalRow[];
  errors: { rowNo: number; message: string }[];
  summary: { total: number; parsed: number; failed: number };
}

export interface FundReconLineDto {
  currencyCode: string;
  systemBalance: number;
  physicalActual: number;
  variance: number;
  status: 'MATCH' | 'OVERAGE' | 'SHORTAGE';
  denominations?: Array<{ denomination: number; quantity: number; amount: number }>;
}

export interface FundReconSheetDto {
  id: string;
  countType: 'OPENING' | 'CLOSING';
  branchId: string;
  branchCode: string;
  branchName: string;
  shiftId: string | null;
  shiftCode: string | null;
  businessDate: string;
  countedAt: string;
  countedByName: string;
  note: string | null;
  status: 'MATCH' | 'VARIANCE';
  matchedCount: number;
  varianceCount: number;
  lines: FundReconLineDto[];
}

export const reconApi = {
  runs: (branchId?: string, provider?: 'WU' | 'MG') =>
    httpClient.get<ReconRunDto[]>('/reconciliation/runs', { params: { branchId, provider } }).then((r) => r.data),
  fundReconciliation: (branchId?: string) =>
    httpClient.get<FundReconSheetDto[]>('/reconciliation/fund', { params: branchId ? { branchId } : {} }).then((r) => r.data),
  items: (runId: string) =>
    httpClient.get<ReconItemDto[]>(`/reconciliation/runs/${runId}/items`).then((r) => r.data),
  run: (input: RunReconInput) =>
    httpClient.post<ReconRunDto>('/reconciliation/run', input).then((r) => r.data),
  submittedBranchRuns: (provider: 'WU' | 'MG', branchId?: string) =>
    httpClient.get<ReconRunDto[]>(`/reconciliation/${provider.toLowerCase()}/submitted-branch-runs`, { params: { branchId } }).then((r) => r.data),
  createFinalRun: (provider: 'WU' | 'MG', branchRunIds: string[]) =>
    httpClient.post<ReconRunDto>(`/reconciliation/${provider.toLowerCase()}/final-runs`, { branchRunIds }).then((r) => r.data),
  cancelBranchRun: (runId: string, reason: string) =>
    httpClient.post<ReconRunDto>(`/reconciliation/branch-runs/${runId}/cancel`, { reason }).then((r) => r.data),
  parseJournal: (provider: 'WU' | 'MG', file: File) => {
    const form = new FormData();
    form.append('file', file);
    return httpClient
      .post<ParseJournalResult>('/reconciliation/parse-journal', form, {
        params: { provider },
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 120_000, // OCR file PDF scan có thể mất vài chục giây
      })
      .then((r) => r.data);
  },
};
