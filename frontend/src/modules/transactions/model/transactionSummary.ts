import type { AggregatedTransaction, TransactionSource } from './transaction.types';

export function summarizeTransactions(records: Pick<AggregatedTransaction, 'source' | 'summaryCurrency' | 'summaryAmount'>[]) {
  const counts: Record<TransactionSource, number> = { WU: 0, MG: 0, FX: 0, DOMESTIC: 0 };
  let usd = 0;
  let vnd = 0;
  for (const record of records) {
    counts[record.source] += 1;
    if (record.summaryCurrency === 'USD') usd += record.summaryAmount;
    else vnd += record.summaryAmount;
  }
  return { count: records.length, counts, usd: Number(usd.toFixed(2)), vnd: Math.round(vnd) };
}
