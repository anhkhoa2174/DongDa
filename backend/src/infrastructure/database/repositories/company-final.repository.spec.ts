import { PrismaReconciliationRepository } from './prisma-reconciliation.repository';

const date = new Date('2026-11-14T00:00:00Z');
const matchedItem = {
  status: 'MATCHED', code: '1234567890', transactionId: 't', branchId: 'DN',
  systemAmount: 100, journalAmount: 100, varianceAmount: 0, currencyCode: 'USD', previousMatchRunId: 'old-final',
};

describe('company Final evidence and isolation', () => {
  function fixture(lifecycle = 'RECONCILED', evidenceOverride = {}) {
    const transaction = {
      id: 't', branch_id: 'DN', operation_code: 'WU', status: 'COMPLETED',
      wu_transaction_details: { mtcn: '1234567890', paid_currency: 'USD', wu_usd_amount: 100 },
      debt_account: { status: 'ACTIVE', lifecycle_status: lifecycle, reconciliation_run_id: 'old-final', currency_code: 'USD' },
    };
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ employees: { branches: { company_id: 'company-a' } } }) },
      customer_transactions: { findMany: jest.fn().mockResolvedValue([transaction]) },
      reconciliation_items: { findMany: jest.fn().mockResolvedValue([{
        transaction_id: 't', reconciliation_run_id: 'old-final', code: '1234567890', currency_code: 'USD', system_amount: 100, journal_amount: 100, ...evidenceOverride,
      }]) },
      reconciliation_runs: { findMany: jest.fn().mockResolvedValue([]) },
    };
    return { prisma, transaction, repo: new PrismaReconciliationRepository(prisma as any, {} as any) };
  }

  it.each(['RECONCILED', 'SETTLED'])('requires original confirmed Final evidence for %s debts', async (lifecycle) => {
    const { prisma, repo } = fixture(lifecycle);
    const result = await repo.listSystemTxByProvider('WU', date, date, undefined, 'admin');
    expect(result[0].previousMatchRunId).toBe('old-final');
    expect(prisma.customer_transactions.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ branches: { company_id: 'company-a' }, business_date: { gte: date, lte: date }, status: 'COMPLETED' }) }));
    expect(prisma.reconciliation_items.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: 'MATCHED', reconciliation_runs: expect.objectContaining({ stage: 'FINAL', scope: 'COMPANY', posted_at: { not: null } }) }) }));
  });

  it('does not treat PENDING debts as historically confirmed', async () => {
    const { prisma, repo } = fixture('PENDING');
    expect((await repo.listSystemTxByProvider('WU', date, date, undefined, 'admin'))[0].previousMatchRunId).toBeUndefined();
    expect(prisma.reconciliation_items.findMany).not.toHaveBeenCalled();
  });

  it.each([
    { code: '9999999999' }, { currency_code: 'VND' }, { journal_amount: 100.01 },
    { system_amount: 99.99 }, { reconciliation_run_id: 'unrelated-final' },
  ])('rejects mismatched historical evidence %j', async (override) => {
    const { repo } = fixture('RECONCILED', override);
    expect((await repo.listSystemTxByProvider('WU', date, date, undefined, 'admin'))[0].previousMatchRunId).toBeUndefined();
  });

  it('restricts selectable Journal sources to the operator company', async () => {
    const { prisma, repo } = fixture();
    await repo.getBranchRunsForFinal('WU', ['run-bh'], 'admin');
    expect(prisma.reconciliation_runs.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ branches: { company_id: 'company-a' }, id: { in: ['run-bh'] } }) }));
  });

  it('fails closed when the operator company cannot be determined', async () => {
    const { prisma, repo } = fixture();
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(repo.listSystemTxByProvider('WU', date, date, undefined, 'admin')).rejects.toThrow('Không xác định được công ty');
    expect(prisma.customer_transactions.findMany).not.toHaveBeenCalled();
  });
});

describe('Final persistence and financial revalidation', () => {
  function financialFixture(lifecycle = 'SETTLED', transactionOverride = {}, accountOverride = {}) {
    const tx = {
      $executeRaw: jest.fn(),
      debt_accounts: {
        findMany: jest.fn().mockResolvedValueOnce([{ id: 'debt' }]).mockResolvedValueOnce([{
          id: 'debt', transaction_id: 't', lifecycle_status: lifecycle, currency_code: 'USD', reconciliation_run_id: 'old-final', ...accountOverride,
        }]),
        updateMany: jest.fn(),
      },
      customer_transactions: { findMany: jest.fn().mockResolvedValue([{
        id: 't', status: 'COMPLETED', operation_code: 'WU', wu_transaction_details: { mtcn: '1234567890', paid_currency: 'USD', wu_usd_amount: 100 }, ...transactionOverride,
      }]) },
    };
    return { tx, repo: new PrismaReconciliationRepository({} as any, {} as any) };
  }

  it.each(['RECONCILED', 'SETTLED'])('does not reopen or update an already %s debt', async (state) => {
    const { tx, repo } = financialFixture(state);
    expect(await (repo as any).postActualDebt(tx, 'new-final', [matchedItem], date)).toBe(0);
    expect(tx.debt_accounts.updateMany).not.toHaveBeenCalled();
  });

  it('rejects a carried match whose debt was reset to PENDING', async () => {
    const { tx, repo } = financialFixture('PENDING');
    await expect((repo as any).postActualDebt(tx, 'new-final', [matchedItem], date)).rejects.toThrow('không còn hợp lệ');
    expect(tx.debt_accounts.updateMany).not.toHaveBeenCalled();
  });

  it.each([{ status: 'VOIDED' }, { wu_transaction_details: { mtcn: '1234567890', paid_currency: 'USD', wu_usd_amount: 100.01 } }])('rejects transactions changed while Final was running: %j', async (override) => {
    const { tx, repo } = financialFixture('PENDING', override);
    await expect((repo as any).postActualDebt(tx, 'new-final', [{ ...matchedItem, previousMatchRunId: undefined }], date)).rejects.toThrow('Giao dịch đã thay đổi');
    expect(tx.debt_accounts.updateMany).not.toHaveBeenCalled();
  });

  it('stores historical matches with provenance without fabricating uploaded Journal rows', async () => {
    const tx = {
      $executeRaw: jest.fn(),
      reconciliation_runs: { count: jest.fn().mockResolvedValue(1), create: jest.fn().mockResolvedValue({ id: 'new-final' }), updateMany: jest.fn() },
      journal_upload_files: { create: jest.fn().mockResolvedValue({ id: 'file' }) },
      journal_batches: { create: jest.fn().mockResolvedValue({ id: 'batch' }) },
      journal_rows: { create: jest.fn() },
      reconciliation_final_sources: { createMany: jest.fn() },
    };
    const repo = new PrismaReconciliationRepository({ $transaction: (fn: any) => fn(tx) } as any, {} as any);
    jest.spyOn(repo as any, 'postActualDebt').mockResolvedValue(0);
    await repo.saveRun({ provider: 'WU', businessDate: date, scope: 'COMPANY', currencyCode: 'USD', createdByUserId: 'admin', stage: 'FINAL', sourceRunIds: ['bh-run'], postFinancial: true,
      result: { items: [matchedItem as any], matchedCount: 1, totalCount: 1, matchRate: 1, systemTotal: 100, journalTotal: 100, varianceTotal: 0 },
    });
    expect(tx.journal_rows.create).not.toHaveBeenCalled();
    expect(tx.journal_batches.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ row_count: 0, total_amount: 0 }) }));
    expect(tx.reconciliation_runs.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ reconciliation_items: { create: [expect.objectContaining({ previous_match_run_id: 'old-final', journal_row_id: null, transaction_id: 't' })] } }) }));
  });
});
