import { ConflictException } from '@nestjs/common';
import { PrismaReconciliationRepository } from './prisma-reconciliation.repository';
import { CreateProviderFinalRunUseCase } from '../../../application/use-cases/reconciliation/reconciliation.use-cases';
import { UserRole } from '../../../domain/entities/user.entity';

const item = { status: 'MATCHED', code: '1234567890', transactionId: 't', branchId: 'b', systemAmount: 100.02, journalAmount: 100.02, varianceAmount: 0, currencyCode: 'USD' };
const current = { id: 't', status: 'COMPLETED', operation_code: 'WU', wu_transaction_details: { mtcn: item.code, paid_currency: 'USD', wu_usd_amount: 100.02 } };

function fixture(transactions: any[] = [current], debtOverride = {}) {
  const accounts = transactions.length > 1
    ? transactions.map((transaction) => ({ id: `debt-${transaction.id}`, transaction_id: transaction.id, lifecycle_status: 'PENDING', currency_code: 'USD', ...debtOverride }))
    : [{ id: 'debt', transaction_id: 't', lifecycle_status: 'PENDING', currency_code: 'USD', ...debtOverride }];
  const tx = {
    $executeRaw: jest.fn(),
    debt_accounts: { findMany: jest.fn().mockResolvedValueOnce(accounts).mockResolvedValueOnce(accounts), updateMany: jest.fn().mockResolvedValue({ count: accounts.length }) },
    customer_transactions: { findMany: jest.fn().mockResolvedValue(transactions) },
  };
  const repo = new PrismaReconciliationRepository({} as any, {} as any);
  return { tx, repo, post: (items = [item]) => (repo as any).postActualDebt(tx, 'final', items, new Date(), 'WU') };
}

describe('reconciliation conflict diagnostics', () => {
  it('posts unchanged exact amounts with the original lock order', async () => {
    const { tx, post } = fixture();
    expect(await post()).toBe(1);
    expect(tx.$executeRaw.mock.calls.map((call) => call[1])).toEqual(['t', 'debt']);
  });

  it.each([
    ['status', { ...current, status: 'VOIDED' }, 'COMPLETED', 'VOIDED'],
    ['reference', { ...current, wu_transaction_details: { ...current.wu_transaction_details, mtcn: '9999999999' } }, item.code, '9999999999'],
    ['paidCurrency', { ...current, wu_transaction_details: { ...current.wu_transaction_details, paid_currency: 'VND', wu_vnd_amount: 100.02 } }, 'USD', 'VND'],
    ['amount', { ...current, wu_transaction_details: { ...current.wu_transaction_details, wu_usd_amount: 101 } }, '100.02', '101.00'],
    ['amount', { ...current, wu_transaction_details: { ...current.wu_transaction_details, wu_usd_amount: NaN } }, '100.02', 'NaN'],
    ['reference', { ...current, wu_transaction_details: null }, item.code, null],
    ['provider', { ...current, operation_code: 'MG', mg_transaction_details: { reference_no: 'AB12CD34', paid_currency: 'USD' }, amount: 100.02 }, 'WU', 'MG'],
  ])('reports %s changes with precise old/current values', async (field, transaction, before, after) => {
    const { tx, post } = fixture([transaction]);
    try {
      await post();
      throw new Error('Expected a conflict');
    } catch (error) {
      expect(error).toBeInstanceOf(ConflictException);
      expect((error as ConflictException).getStatus()).toBe(409);
      expect((error as ConflictException).getResponse()).toEqual(expect.objectContaining({
        code: 'RECONCILIATION_TRANSACTION_CHANGED', conflicts: [expect.objectContaining({
          transactionId: 't', reference: item.code,
          changes: expect.arrayContaining([{ field, before, current: after }]),
        })],
      }));
    }
    expect(tx.debt_accounts.updateMany).not.toHaveBeenCalled();
  });

  it('reports a missing transaction instead of a generic message', async () => {
    const { post, tx } = fixture([]);
    await expect(post()).rejects.toMatchObject({ response: expect.objectContaining({
      code: 'RECONCILIATION_TRANSACTION_CHANGED', conflicts: [expect.objectContaining({ changes: expect.arrayContaining([{ field: 'status', before: 'COMPLETED', current: null }]) })],
    }) });
    expect(tx.debt_accounts.updateMany).not.toHaveBeenCalled();
  });

  it('collects multiple changed transactions before rejecting the whole operation', async () => {
    const { post, tx } = fixture([{ ...current, status: 'VOIDED' }, { ...current, id: 'u', status: 'VOIDED' }]);
    await expect(post([item, { ...item, transactionId: 'u' }])).rejects.toMatchObject({ response: expect.objectContaining({ conflicts: [expect.objectContaining({ transactionId: 't' }), expect.objectContaining({ transactionId: 'u' })] }) });
    expect(tx.debt_accounts.updateMany).not.toHaveBeenCalled();
  });

  it('does not mislabel inconsistent MATCHED results as concurrent transaction edits', async () => {
    const { post, tx } = fixture();
    await expect(post([{ ...item, journalAmount: 100.01 }])).rejects.toMatchObject({ response: expect.objectContaining({ code: 'RECONCILIATION_RESULT_INVALID' }) });
    expect(tx.debt_accounts.updateMany).not.toHaveBeenCalled();
  });

  it('still reports a voided transaction when its debt was cancelled atomically', async () => {
    const { post } = fixture([{ ...current, status: 'VOIDED' }], { lifecycle_status: 'CANCELLED' });
    await expect(post()).rejects.toMatchObject({ response: expect.objectContaining({ code: 'RECONCILIATION_TRANSACTION_CHANGED' }) });
  });

  it('propagates conflicts to the Prisma transaction boundary without posting debt', async () => {
    const { tx } = fixture([{ ...current, status: 'VOIDED' }]);
    const context = {
      ...tx,
      reconciliation_runs: { count: jest.fn().mockResolvedValue(1), create: jest.fn().mockResolvedValue({ id: 'f' }), updateMany: jest.fn() },
      reconciliation_final_sources: { createMany: jest.fn() },
      journal_upload_files: { create: jest.fn().mockResolvedValue({ id: 'file' }) },
      journal_batches: { create: jest.fn().mockResolvedValue({ id: 'batch' }) },
      journal_rows: { create: jest.fn().mockResolvedValue({ id: 'row' }) },
    };
    const notifications = { notifyUsers: jest.fn() };
    const repo = new PrismaReconciliationRepository({ $transaction: (cb: any) => cb(context) } as any, notifications as any);
    const date = new Date('2026-11-30T00:00:00Z');
    await expect(repo.saveRun({ provider: 'WU', businessDate: date, scope: 'COMPANY', currencyCode: 'USD', createdByUserId: 'a', stage: 'FINAL', postFinancial: true, sourceRunIds: ['s'],
      result: { items: [item as any], matchedCount: 1, totalCount: 1, matchRate: 1, systemTotal: 100.02, journalTotal: 100.02, varianceTotal: 0 },
    })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.debt_accounts.updateMany).not.toHaveBeenCalled();
    expect(notifications.notifyUsers).not.toHaveBeenCalled();
  });
});

it('returns an actionable validation error for invalid precision before saving a Final', async () => {
  const date = new Date('2026-11-30T00:00:00Z');
  const repo = { getBranchRunsForFinal: async () => [{ summary: { branchId: 'b', dateFrom: date, dateTo: date, currencyCode: 'USD', submittedAt: date }, rows: [{ code: item.code, amount: 100.005, currencyCode: 'USD' }] }], listSystemTxByProvider: async () => [], saveRun: jest.fn() };
  await expect(new CreateProviderFinalRunUseCase(repo as any).execute('WU', ['s'], { id: 'a', role: UserRole.ADMIN })).rejects.toMatchObject({ response: expect.objectContaining({ code: 'RECONCILIATION_INVALID_AMOUNT' }) });
  expect(repo.saveRun).not.toHaveBeenCalled();
});
