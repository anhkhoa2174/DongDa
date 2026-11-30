// Domain Entity: Đối chiếu Journal (WU/MG)
// Layer: Domain
//
// So khớp GD hệ thống với dòng Journal cuối ngày theo MSKH/Reference.
// Khóa: code (MSKH cho WU, Reference Number cho MG).

import { equalMoney, moneyFromMinor, moneyToMinor, sumMoney } from './reconciliation-money';

export enum ReconItemStatus {
  MATCHED = 'MATCHED',
  MISSING_IN_SYSTEM = 'MISSING_IN_SYSTEM', // Journal có, hệ thống không
  MISSING_IN_JOURNAL = 'MISSING_IN_JOURNAL', // hệ thống có, Journal không
  AMOUNT_VARIANCE = 'AMOUNT_VARIANCE', // khớp mã, lệch số tiền
  DUPLICATE_IN_JOURNAL = 'DUPLICATE_IN_JOURNAL', // cùng mã + loại tiền xuất hiện nhiều lần trong Journal
}

// F9.1 — Phiếu kiểm quỹ gần nhất của từng chi nhánh.
export type FundReconStatus = 'MATCH' | 'OVERAGE' | 'SHORTAGE';

export interface FundReconLine {
  currencyCode: string;
  systemBalance: number;
  physicalActual: number;
  variance: number;
  status: FundReconStatus;
  denominations?: Array<{ denomination: number; quantity: number; amount: number }>;
}

export interface FundReconSheet {
  id: string;
  countType: 'OPENING' | 'CLOSING';
  branchId: string;
  branchCode: string;
  branchName: string;
  shiftId: string | null;
  shiftCode: string | null;
  businessDate: Date;
  countedAt: Date;
  countedByName: string;
  note: string | null;
  status: 'MATCH' | 'VARIANCE';
  matchedCount: number;
  varianceCount: number;
  lines: FundReconLine[];
}

export interface SystemTxn {
  code: string; // MSKH / Reference
  transactionId: string;
  branchId: string;
  amount: number; // USD
  currencyCode: 'USD' | 'VND';
  customerName?: string | null;
  previousMatchRunId?: string;
}

export interface JournalRow {
  code: string;
  amount: number; // USD
  currencyCode?: 'USD' | 'VND';
  branchId?: string;
  customerName?: string;
}

export interface ReconItem {
  status: ReconItemStatus;
  code: string;
  transactionId?: string | null;
  branchId?: string | null;
  branchName?: string | null;
  branchCode?: string | null;
  systemAmount: number;
  journalAmount: number;
  varianceAmount: number;
  currencyCode: 'USD' | 'VND';
  customerName?: string | null; // tên khách theo Journal (ưu tiên) hoặc theo hệ thống
  note?: string;
  previousMatchRunId?: string;
  debtStatus?: string | null;
}

export interface ReconResult {
  items: ReconItem[];
  systemTotal: number;
  journalTotal: number;
  varianceTotal: number;
  matchedCount: number;
  totalCount: number;
  matchRate: number; // 0..1
}

export function isFullyMatchedReconciliation(result: ReconResult): boolean {
  const matchedTransactionIds = new Set(result.items
    .filter((item) => item.status === ReconItemStatus.MATCHED && item.transactionId)
    .map((item) => item.transactionId));
  return result.items.every((item) => item.status === ReconItemStatus.MATCHED)
    && equalMoney(result.varianceTotal, 0)
    && matchedTransactionIds.size === result.items.length;
}

export function normalizeReconciliationCode(code: string): string {
  return String(code ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isValidReconciliationCode(code: string, provider: 'WU' | 'MG'): boolean {
  const normalized = normalizeReconciliationCode(code);
  return provider === 'WU' ? /^\d{10}$/.test(normalized) : /^[A-Z0-9]{8}$/.test(normalized);
}

// Thuật toán đối chiếu thuần (không phụ thuộc DB)
export interface ReconcileOptions {
  matchByBranch?: boolean;
  preservePreviousMatches?: boolean;
}

export function reconcile(
  system: SystemTxn[],
  journal: JournalRow[],
  options: ReconcileOptions = {},
): ReconResult {
  // Validate even unmatched rows; invalid precision must not silently pass through.
  [...system, ...journal].forEach((row) => moneyToMinor(row.amount));
  const items: ReconItem[] = [];
  const matchByBranch = options.matchByBranch ?? true;
  const key = (code: string, currency: string, branchId?: string | null) =>
    `${matchByBranch ? (branchId ?? '') : 'COMPANY'}::${normalizeReconciliationCode(code)}::${currency}`;
  const sysByCode = new Map<string, SystemTxn[]>();
  for (const txn of system) {
    const matchKey = key(txn.code, txn.currencyCode, txn.branchId);
    const candidates = sysByCode.get(matchKey) ?? [];
    candidates.push(txn);
    sysByCode.set(matchKey, candidates);
  }
  const matchedTransactionIds = new Set<string>();
  const seenJournalKeys = new Set<string>();
  const uploadedCodes = new Set(journal.map((row) => normalizeReconciliationCode(row.code)));

  for (const jr of journal) {
    const currencyCode = jr.currencyCode ?? 'USD';
    const code = normalizeReconciliationCode(jr.code);
    const matchKey = key(code, currencyCode, jr.branchId);
    if (seenJournalKeys.has(matchKey)) {
      items.push({
        status: ReconItemStatus.DUPLICATE_IN_JOURNAL, code,
        branchId: jr.branchId ?? null, currencyCode, customerName: jr.customerName ?? null,
        systemAmount: 0, journalAmount: jr.amount, varianceAmount: jr.amount,
        note: 'MTCN/Reference và loại tiền bị lặp trong Journal',
      });
      continue;
    }
    seenJournalKeys.add(matchKey);
    const sys = sysByCode.get(matchKey)?.shift();
    if (!sys) {
      items.push({
        status: ReconItemStatus.MISSING_IN_SYSTEM, code,
        branchId: jr.branchId ?? null, currencyCode, customerName: jr.customerName ?? null,
        systemAmount: 0, journalAmount: jr.amount, varianceAmount: jr.amount,
        note: 'Journal có nhưng hệ thống chưa ghi nhận',
      });
      continue;
    }
    matchedTransactionIds.add(sys.transactionId);
    const variance = moneyFromMinor(moneyToMinor(sys.amount) - moneyToMinor(jr.amount));
    if (equalMoney(sys.amount, jr.amount)) {
      items.push({
        status: ReconItemStatus.MATCHED, code, transactionId: sys.transactionId,
        branchId: sys.branchId, currencyCode, systemAmount: sys.amount, journalAmount: jr.amount, varianceAmount: 0,
        customerName: jr.customerName ?? sys.customerName ?? null,
      });
    } else {
      items.push({
        status: ReconItemStatus.AMOUNT_VARIANCE, code, transactionId: sys.transactionId,
        branchId: sys.branchId, currencyCode, systemAmount: sys.amount, journalAmount: jr.amount, varianceAmount: variance,
        customerName: jr.customerName ?? sys.customerName ?? null,
        note: `Lệch ${variance} ${currencyCode}`,
      });
    }
  }

  for (const sys of system) {
    if (!matchedTransactionIds.has(sys.transactionId)) {
      // A conflicting upload must remain a discrepancy, including a wrong Paid
      // Currency. Only carry evidence when this reference is absent altogether.
      const hasUploadedReference = uploadedCodes.has(normalizeReconciliationCode(sys.code));
      if (options.preservePreviousMatches && sys.previousMatchRunId && !hasUploadedReference) {
        items.push({
          status: ReconItemStatus.MATCHED, code: normalizeReconciliationCode(sys.code), transactionId: sys.transactionId,
          branchId: sys.branchId, currencyCode: sys.currencyCode,
          systemAmount: sys.amount, journalAmount: sys.amount, varianceAmount: 0,
          customerName: sys.customerName ?? null, previousMatchRunId: sys.previousMatchRunId,
          note: `Đã khớp tại Final ${sys.previousMatchRunId}`,
        });
        continue;
      }
      items.push({
        status: ReconItemStatus.MISSING_IN_JOURNAL, code: normalizeReconciliationCode(sys.code), transactionId: sys.transactionId,
        branchId: sys.branchId, currencyCode: sys.currencyCode, systemAmount: sys.amount, journalAmount: 0, varianceAmount: sys.amount,
        customerName: sys.customerName ?? null,
        note: 'Hệ thống có nhưng Journal thiếu',
      });
    }
  }

  const systemTotal = sumMoney(system.map((row) => row.amount));
  const journalTotal = sumMoney([
    ...journal.map((row) => row.amount),
    ...items.filter((item) => item.previousMatchRunId).map((item) => item.journalAmount),
  ]);
  const matchedCount = items.filter((i) => i.status === ReconItemStatus.MATCHED).length;
  const totalCount = items.length;
  return {
    items,
    systemTotal,
    journalTotal,
    varianceTotal: moneyFromMinor(moneyToMinor(systemTotal) - moneyToMinor(journalTotal)),
    matchedCount,
    totalCount,
    matchRate: totalCount > 0 ? matchedCount / totalCount : 1,
  };
}
