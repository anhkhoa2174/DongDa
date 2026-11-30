import { equalMoney, formatMinor, moneyFromMinor, moneyToMinor, ReconciliationMoneyError, sumMoney } from './reconciliation-money';
import { reconcile, isFullyMatchedReconciliation } from './reconciliation.entity';

describe('exact reconciliation money', () => {
  it.each([['100.02', 10002n], [0, 0n], ['0.29', 29n], ['-0.01', -1n], ['90071992547409.91', 9007199254740991n]])('parses %s without floating-point multiplication', (value, expected) => {
    expect(moneyToMinor(value)).toBe(expected);
  });
  it.each([NaN, Infinity, -Infinity, 100.005, '0.30000000000000004', '1e20', '90071992547409.92', '', 'abc'])('rejects invalid/unsafe amount %s', (value) => {
    expect(() => moneyToMinor(value)).toThrow(ReconciliationMoneyError);
  });
  it('rejects conversion that would lose a cent at the numeric API boundary', () => {
    expect(() => moneyFromMinor(9007199254740991n)).toThrow(ReconciliationMoneyError);
  });
  it('sums cents exactly and validates accumulated totals', () => {
    expect(sumMoney([0.1, 0.2, 100.02])).toBe(100.32);
    expect(() => sumMoney(['90071992547409.90', '100.00'])).toThrow(ReconciliationMoneyError);
    expect(formatMinor(-1n)).toBe('-0.01');
    expect(equalMoney('100.00', 100)).toBe(true);
  });
  it.each([[100.02, 100.01, 0.01], [100.01, 100.02, -0.01]])('reports one-cent variance for %s vs %s', (system, journal, variance) => {
    const result = reconcile([{ code: 'A', transactionId: 't', branchId: 'b', amount: system, currencyCode: 'USD' }], [{ code: 'A', amount: journal, branchId: 'b', currencyCode: 'USD' }]);
    expect(result.items[0].status).toBe('AMOUNT_VARIANCE');
    expect(result.items[0].varianceAmount).toBe(variance);
    expect(result.varianceTotal).toBe(variance);
    expect(isFullyMatchedReconciliation(result)).toBe(false);
  });
  it('matches identical cents and produces exact totals across many rows', () => {
    const system = Array.from({ length: 1000 }, (_, i) => ({ code: String(i), transactionId: String(i), branchId: 'b', amount: 0.29, currencyCode: 'USD' as const }));
    const result = reconcile(system, system);
    expect(result.systemTotal).toBe(290);
    expect(result.journalTotal).toBe(290);
    expect(isFullyMatchedReconciliation(result)).toBe(true);
  });
  it('rejects invalid precision even on unmatched Journal rows', () => {
    expect(() => reconcile([], [{ code: 'A', amount: 100.005 }])).toThrow(ReconciliationMoneyError);
  });
});
