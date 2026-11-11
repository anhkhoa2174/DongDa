// Only strip suffixes belonging to known voucher formats, never arbitrary IDs.
export function fundHistoryTaskNo(movementNo: string): string {
  if (/^(PT|PC)-\d+-\d+-\d{2,}$/.test(movementNo)) return movementNo.replace(/-\d{2,}$/, '');
  const conversion = movementNo.match(/^(QDA-(?:MUA|BAN)-\d+-\d+)-(?:\d+-)?(?:IN|OUT)$/);
  if (conversion) return conversion[1];
  if (/^CKNB-\d+-\d+-(IN|OUT)$/.test(movementNo)) return movementNo.replace(/-(IN|OUT)$/, '');
  if (/^DEBT-BATCH-\d+-\d+-\d+$/.test(movementNo)) return movementNo.replace(/-\d+$/, '');
  return movementNo;
}

export function bankHistoryDirection(movement: { balance_before: unknown; balance_after: unknown }): 'RECEIPT' | 'EXPENSE' {
  return Number(movement.balance_after) > Number(movement.balance_before) ? 'RECEIPT' : 'EXPENSE';
}
