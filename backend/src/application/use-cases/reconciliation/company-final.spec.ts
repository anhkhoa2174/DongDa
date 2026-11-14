import { CreateProviderFinalRunUseCase } from './reconciliation.use-cases';
import { UserRole } from '../../../domain/entities/user.entity';
import { reconcile } from '../../../domain/entities/reconciliation.entity';

const date = new Date('2026-11-14T00:00:00Z');

describe('company-wide Final with selected Journal sources', () => {
  it.each(['WU', 'MG'] as const)('%s matches BH Journal to DN without selecting DN and includes HO/other branches', async (provider) => {
    const code = provider === 'WU' ? '1234567890' : 'AB12CD34';
    const repo = {
      getBranchRunsForFinal: jest.fn().mockResolvedValue([{
        summary: { id: 'bh-run', branchId: 'BH', dateFrom: date, dateTo: date, currencyCode: 'USD', submittedAt: date },
        rows: [{ code, amount: 100, currencyCode: 'USD', branchId: 'BH' }],
      }]),
      listSystemTxByProvider: jest.fn().mockResolvedValue([
        { transactionId: 'dn-tx', branchId: 'DN', code, currencyCode: 'USD', amount: 100 },
        { transactionId: 'ho-tx', branchId: 'HO', code: 'OTHER000', currencyCode: 'USD', amount: 200 },
        { transactionId: 'old-tx', branchId: 'LHP', code: 'OLD00000', currencyCode: 'USD', amount: 50, previousMatchRunId: 'previous-final' },
      ]),
      saveRun: jest.fn().mockImplementation((input) => input),
    };
    await new CreateProviderFinalRunUseCase(repo as any).execute(provider, ['bh-run'], { id: 'admin', role: UserRole.ADMIN });
    const result = repo.saveRun.mock.calls[0][0];
    expect(repo.getBranchRunsForFinal).toHaveBeenCalledWith(provider, ['bh-run'], 'admin');
    expect(repo.listSystemTxByProvider).toHaveBeenCalledWith(provider, date, date, undefined, 'admin');
    expect(result.sourceRunIds).toEqual(['bh-run']);
    expect(result.result).toEqual(expect.objectContaining({ totalCount: 3, matchedCount: 2, systemTotal: 350, journalTotal: 150, varianceTotal: 200 }));
    expect(result.result.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ transactionId: 'dn-tx', status: 'MATCHED', branchId: 'DN' }),
      expect.objectContaining({ transactionId: 'ho-tx', status: 'MISSING_IN_JOURNAL' }),
      expect.objectContaining({ transactionId: 'old-tx', status: 'MATCHED', previousMatchRunId: 'previous-final' }),
    ]));
  });
});

describe('historical match visibility without hiding discrepancies', () => {
  const transaction = { code: '1234567890', transactionId: 'old', branchId: 'DN', amount: 100, currencyCode: 'USD' as const, previousMatchRunId: 'final-1' };
  const options = { matchByBranch: false, preservePreviousMatches: true };

  it('keeps confirmed transactions visible when the new upload omits them', () => {
    const result = reconcile([transaction], [], options);
    expect(result).toEqual(expect.objectContaining({ matchedCount: 1, systemTotal: 100, journalTotal: 100, varianceTotal: 0 }));
    expect(result.items[0].previousMatchRunId).toBe('final-1');
  });

  it('matches a reuploaded row once without adding the historical amount again', () => {
    const result = reconcile([transaction], [{ code: transaction.code, amount: 100, currencyCode: 'USD' }], options);
    expect(result).toEqual(expect.objectContaining({ totalCount: 1, matchedCount: 1, journalTotal: 100 }));
    expect(result.items[0].previousMatchRunId).toBeUndefined();
  });

  it('does not use history to cover a newly uploaded amount variance', () => {
    const result = reconcile([transaction], [{ code: transaction.code, amount: 99, currencyCode: 'USD' }], options);
    expect(result.items[0].status).toBe('AMOUNT_VARIANCE');
    expect(result.matchedCount).toBe(0);
  });

  it('does not use history to cover an uploaded wrong Paid Currency', () => {
    const result = reconcile([transaction], [{ code: transaction.code, amount: 100, currencyCode: 'VND' }], options);
    expect(result.matchedCount).toBe(0);
    expect(result.items.map((item) => item.status)).toEqual(['MISSING_IN_SYSTEM', 'MISSING_IN_JOURNAL']);
  });

  it('keeps duplicate reuploads visible instead of silently deduplicating them', () => {
    const row = { code: transaction.code, amount: 100, currencyCode: 'USD' as const };
    const result = reconcile([transaction], [row, row], options);
    expect(result.items.map((item) => item.status)).toEqual(['MATCHED', 'DUPLICATE_IN_JOURNAL']);
    expect(result.journalTotal).toBe(200);
  });

  it('never carries matches into branch-stage reconciliation', () => {
    expect(reconcile([transaction], []).items[0].status).toBe('MISSING_IN_JOURNAL');
  });

  it('does not manufacture a match for a pending transaction without evidence', () => {
    expect(reconcile([{ ...transaction, previousMatchRunId: undefined }], [], options).items[0].status).toBe('MISSING_IN_JOURNAL');
  });
});
