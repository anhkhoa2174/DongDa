import axios from 'axios';

export interface ReconciliationConflict {
  transactionId: string;
  reference: string;
  changes: Array<{ field: string; before: string | null; current: string | null }>;
}

export function getReconciliationConflicts(error: unknown): ReconciliationConflict[] | null {
  if (!axios.isAxiosError(error) || error.response?.status !== 409) return null;
  const body = error.response.data;
  if (body?.code !== 'RECONCILIATION_TRANSACTION_CHANGED' || !Array.isArray(body.conflicts) || !body.conflicts.length) return null;
  const valid = body.conflicts.every((item: ReconciliationConflict) => item && typeof item.transactionId === 'string'
    && typeof item.reference === 'string' && Array.isArray(item.changes) && item.changes.length
    && item.changes.every((change) => change && typeof change.field === 'string'
      && (change.before === null || typeof change.before === 'string')
      && (change.current === null || typeof change.current === 'string')));
  return valid ? body.conflicts : null;
}
