import type { JournalRowInput, ReconItemDto, ReconRunDto } from '../api/reconciliation.api';

// Reuse only uploaded Journal evidence, never synthesize rows from system-only or carried matches.
export function journalRowsForRetry(run: ReconRunDto, items: ReconItemDto[]): JournalRowInput[] {
  return items
    .filter((item) => item.status !== 'MISSING_IN_JOURNAL' && !item.previousMatchRunId)
    .map((item) => ({
      code: item.code,
      amount: item.journalAmount,
      currencyCode: run.currencyCode as 'USD' | 'VND',
      customerName: item.customerName ?? undefined,
    }));
}
