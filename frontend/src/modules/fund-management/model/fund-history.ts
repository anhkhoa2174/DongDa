import type { FundMovementHistoryDto } from '../api/centralFund.api';

export function groupFundHistory(items: FundMovementHistoryDto[]) {
  const groups = new Map<string, FundMovementHistoryDto[]>();
  for (const item of items) {
    // Legacy API responses can still group rows with the same voucher number.
    const key = item.taskNo ?? `${item.sourceType}:${item.documentNo}`;
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  return [...groups].map(([id, rows]) => ({
    id,
    documentNo: rows[0].taskNo ?? rows[0].documentNo,
    occurredAt: rows.reduce((latest, row) => row.occurredAt > latest ? row.occurredAt : latest, rows[0].occurredAt),
    rows,
  })).sort((left, right) => Date.parse(right.occurredAt) - Date.parse(left.occurredAt));
}

export function summarizeFundFlows(items: FundMovementHistoryDto[], incoming: boolean) {
  const totals = new Map<string, number>();
  for (const item of items) {
    const isIncoming = item.kind === 'RECEIPT' || item.kind === 'TRANSFER_IN';
    if (isIncoming !== incoming) continue;
    totals.set(item.currencyCode, (totals.get(item.currencyCode) ?? 0) + Number(item.amount));
  }
  return [...totals].sort(([left], [right]) => left.localeCompare(right));
}
