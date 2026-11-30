import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CancelBranchRunUseCase } from '../../../application/use-cases/reconciliation/reconciliation.use-cases';
import { CancelBranchRunDto } from '../../../application/dtos/reconciliation/reconciliation.dto';
import { UserRole } from '../../../domain/entities/user.entity';
import { PrismaReconciliationRepository } from './prisma-reconciliation.repository';

const input = { runId: 'branch-run-1', userId: 'staff-1', branchId: 'branch-1', reason: 'Journal sai số tiền' };

function setup(overrides: Record<string, unknown> = {}) {
  let current = {
    id: input.runId, run_no: 'RC-BRANCH-1', provider: 'WU', currency_code: 'USD',
    branch_id: 'branch-1', scope: 'BRANCH', stage: 'BRANCH', status: 'PENDING_REVIEW',
    posted_at: null, submitted_at: new Date('2026-11-29T01:00:00Z'),
    period_from: new Date('2026-11-29'), period_to: new Date('2026-11-29'),
    branches: { code: 'NCT', name: 'Nguyễn Chí Thanh' }, final_targets: [],
    system_total_amount: 100, journal_total_amount: 90, variance_amount: 10,
    ...overrides,
  };
  const tx = {
    $executeRaw: jest.fn().mockResolvedValue(undefined),
    reconciliation_runs: {
      findUnique: jest.fn(async () => current),
      findFirst: jest.fn(async (_query: unknown) => current),
      findMany: jest.fn(async () => [current]),
      update: jest.fn(async ({ data }) => { current = { ...current, ...data }; return current; }),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn(),
    },
    audit_logs: { create: jest.fn().mockResolvedValue({}) },
    debt_accounts: { updateMany: jest.fn() },
    ledger_entries: { create: jest.fn() },
    fund_accounts: { update: jest.fn() },
  };
  const prisma = {
    ...tx,
    user: { findUnique: jest.fn().mockResolvedValue({ employees: { branches: { company_id: 'company-1' } } }) },
    reconciliation_items: { groupBy: jest.fn().mockResolvedValue([{ status: 'MATCHED', _count: { _all: 1 } }]) },
    $transaction: jest.fn(async (callback) => callback(tx)),
  };
  const notifications = { notifyUsers: jest.fn().mockResolvedValue(undefined) };
  return { tx, prisma, notifications, repo: new PrismaReconciliationRepository(prisma as any, notifications as any) };
}

describe('CancelBranchRunUseCase', () => {
  it.each([UserRole.ADMIN, UserRole.MANAGER, UserRole.STAFF])('allows %s with server-resolved scope and a trimmed reason', async (role) => {
    const repo = { cancelBranchRun: jest.fn().mockResolvedValue({ status: 'CANCELLED' }) };
    const actor = { id: 'actor', role, branchId: 'branch-1' };
    await new CancelBranchRunUseCase(repo as any).execute('run', '  Sai Journal  ', actor);
    expect(repo.cancelBranchRun).toHaveBeenCalledWith({
      runId: 'run', userId: 'actor', reason: 'Sai Journal',
      branchId: role === UserRole.STAFF ? 'branch-1' : undefined,
    });
  });

  it.each([
    { role: UserRole.AUDITOR, branchId: null },
    { role: UserRole.STAFF, branchId: null },
  ])('rejects actors without mutation rights or branch assignment: %o', async (actor) => {
    const repo = { cancelBranchRun: jest.fn() };
    await expect(new CancelBranchRunUseCase(repo as any).execute('run', 'Sai Journal', { ...actor, id: 'actor' }))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.cancelBranchRun).not.toHaveBeenCalled();
  });

  it.each(['', '  ', 'x'.repeat(501)])('rejects an invalid reason', async (reason) => {
    const repo = { cancelBranchRun: jest.fn() };
    await expect(new CancelBranchRunUseCase(repo as any).execute('run', reason, { id: 'a', role: UserRole.ADMIN }))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(repo.cancelBranchRun).not.toHaveBeenCalled();
  });
});

describe('CancelBranchRunDto', () => {
  it.each([undefined, null, '', '   ', 123, 'x'.repeat(501)])('rejects missing, blank, oversized or nontext reasons: %p', async (reason) => {
    expect(await validate(plainToInstance(CancelBranchRunDto, { reason }))).not.toHaveLength(0);
  });
  it('trims a valid reason at the HTTP boundary', async () => {
    const dto = plainToInstance(CancelBranchRunDto, { reason: '  Journal sai  ' });
    expect(await validate(dto)).toHaveLength(0);
    expect(dto.reason).toBe('Journal sai');
  });
});

describe('PrismaReconciliationRepository.cancelBranchRun', () => {
  it.each([
    ['WU', 'USD'], ['WU', 'VND'], ['MG', 'USD'], ['MG', 'VND'],
  ])('cancels unused %s %s without touching funds, debt or Journal evidence', async (provider, currency_code) => {
    const { repo, tx, notifications } = setup({ provider, currency_code });
    const result = await repo.cancelBranchRun(input);
    expect(result).toEqual(expect.objectContaining({
      status: 'CANCELLED', cancelledAt: expect.any(Date), cancelledByUserId: input.userId,
      cancellationReason: input.reason, canCancel: false, totalCount: 1,
    }));
    expect(tx.$executeRaw.mock.calls[0][1]).toBe(`RECON:${provider}:${currency_code}`);
    expect(tx.$executeRaw.mock.calls[1][0].join('')).toContain('FOR UPDATE');
    expect(tx.reconciliation_runs.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: input.runId, branch_id: input.branchId, scope: 'BRANCH', stage: 'BRANCH',
        branches: { company_id: 'company-1' }, run_no: { not: { startsWith: 'PEND-' } },
      }),
    }));
    expect(tx.audit_logs.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      user_id: input.userId, entity_id: input.runId, action: 'CANCEL_BRANCH_RECONCILIATION',
      before_data: { status: 'PENDING_REVIEW', submittedAt: '2026-11-29T01:00:00.000Z' },
      after_data: expect.objectContaining({ status: 'CANCELLED', reason: input.reason }),
    }) }));
    expect(notifications.notifyUsers).toHaveBeenCalledWith(expect.anything(), {
      roles: ['ADMIN', 'MANAGER'], branchIds: ['branch-1'], userIds: [input.userId],
    }, tx);
    expect(tx.debt_accounts.updateMany).not.toHaveBeenCalled();
    expect(tx.ledger_entries.create).not.toHaveBeenCalled();
    expect(tx.fund_accounts.update).not.toHaveBeenCalled();
  });

  it.each([
    { final_targets: [{ final_run_id: 'final-1' }] },
    { posted_at: new Date() },
    { status: 'CANCELLED', final_targets: [{ final_run_id: 'final-1' }] },
  ])('refuses consumed or posted runs even if Final has variances: %o', async (overrides) => {
    const { repo, tx, notifications } = setup(overrides);
    await expect(repo.cancelBranchRun(input)).rejects.toBeInstanceOf(ConflictException);
    expect(tx.reconciliation_runs.update).not.toHaveBeenCalled();
    expect(tx.audit_logs.create).not.toHaveBeenCalled();
    expect(notifications.notifyUsers).not.toHaveBeenCalled();
  });

  it('is idempotent on a repeated cancellation without overwriting history', async () => {
    const { repo, tx, notifications } = setup();
    const first = await repo.cancelBranchRun(input);
    const repeated = await repo.cancelBranchRun({ ...input, reason: 'Another reason' });
    expect(repeated.cancelledAt).toEqual(first.cancelledAt);
    expect(repeated.cancellationReason).toBe(input.reason);
    expect(tx.reconciliation_runs.update).toHaveBeenCalledTimes(1);
    expect(tx.audit_logs.create).toHaveBeenCalledTimes(1);
    expect(notifications.notifyUsers).toHaveBeenCalledTimes(1);
  });

  it('rejects an absent or out-of-scope sheet without writing', async () => {
    const { repo, tx } = setup();
    tx.reconciliation_runs.findFirst.mockResolvedValueOnce(null as any);
    await expect(repo.cancelBranchRun(input)).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.reconciliation_runs.update).not.toHaveBeenCalled();
  });

  it('rejects an unknown sheet before acquiring a lock', async () => {
    const { repo, tx } = setup();
    tx.reconciliation_runs.findUnique.mockResolvedValueOnce(null as any);
    await expect(repo.cancelBranchRun(input)).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('fails closed if the company cannot be resolved', async () => {
    const { repo, prisma } = setup();
    prisma.user.findUnique.mockResolvedValueOnce(null as any);
    await expect(repo.cancelBranchRun(input)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each(['audit', 'notification'])('propagates %s failure to the transaction boundary', async (source) => {
    const { repo, tx, notifications } = setup();
    const failure = new Error('failed');
    if (source === 'audit') tx.audit_logs.create.mockRejectedValueOnce(failure);
    else notifications.notifyUsers.mockRejectedValueOnce(failure);
    await expect(repo.cancelBranchRun(input)).rejects.toBe(failure);
  });

  it('rechecks the locked row after a Final has consumed it', async () => {
    const { repo, tx } = setup();
    tx.reconciliation_runs.findFirst.mockResolvedValueOnce({ final_targets: [{ final_run_id: 'new-final' }] } as any);
    await expect(repo.cancelBranchRun(input)).rejects.toBeInstanceOf(ConflictException);
    expect(tx.reconciliation_runs.update).not.toHaveBeenCalled();
    expect(tx.$executeRaw.mock.invocationCallOrder[1]).toBeLessThan(tx.reconciliation_runs.findFirst.mock.invocationCallOrder[0]);
  });

  it('rejects stale Final source selection after cancellation under the same lock', async () => {
    const { repo, tx } = setup();
    await repo.cancelBranchRun(input);
    await expect(repo.saveRun({
      provider: 'WU', currencyCode: 'USD', scope: 'COMPANY', stage: 'FINAL',
      businessDate: new Date('2026-11-29'), createdByUserId: 'admin', sourceRunIds: [input.runId],
      postFinancial: true,
      result: { items: [], systemTotal: 0, journalTotal: 0, varianceTotal: 0, totalCount: 0, matchedCount: 0, matchRate: 1 },
    })).rejects.toThrow('đã bị hủy');
    expect(tx.reconciliation_runs.count).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: { not: 'CANCELLED' }, final_targets: { none: {} } }),
    }));
    expect(tx.$executeRaw.mock.calls[2][1]).toBe('RECON:WU:USD');
    expect(tx.reconciliation_runs.create).not.toHaveBeenCalled();
  });

  it('does not allow resubmitting a cancelled sheet', async () => {
    const { repo, tx } = setup({ status: 'CANCELLED' });
    await expect(repo.submitBranchRun('WU', input.runId, input.userId)).rejects.toThrow('đã hủy');
    expect(tx.reconciliation_runs.update).not.toHaveBeenCalled();
  });

  it('allows a new branch run for the same period after cancellation, without reusing the old run', async () => {
    const { repo, tx } = setup();
    await repo.cancelBranchRun(input);
    tx.reconciliation_runs.findFirst.mockImplementationOnce(async (query: any) => {
      expect(query.where).toEqual(expect.objectContaining({
        branch_id: input.branchId, submitted_at: { not: null }, status: { not: 'CANCELLED' },
        period_from: { lte: new Date('2026-11-29') }, period_to: { gte: new Date('2026-11-29') },
      }));
      return null as any;
    });
    tx.reconciliation_runs.create.mockResolvedValueOnce({ id: 'new-branch-run', run_no: 'RC-NEW' });
    Object.assign(tx, {
      journal_upload_files: { create: jest.fn().mockResolvedValue({ id: 'new-file' }) },
      journal_batches: { create: jest.fn().mockResolvedValue({ id: 'new-batch' }) },
    });
    const next = await repo.saveRun({
      provider: 'WU', currencyCode: 'USD', scope: 'BRANCH', branchId: input.branchId, stage: 'BRANCH',
      businessDate: new Date('2026-11-29'), createdByUserId: input.userId,
      submitForFinal: true, postFinancial: false,
      result: { items: [], systemTotal: 0, journalTotal: 0, varianceTotal: 0, totalCount: 0, matchedCount: 0, matchRate: 1 },
    });
    expect(next.id).toBe('new-branch-run');
    expect(tx.reconciliation_runs.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      stage: 'BRANCH', posted_at: null, submitted_at: expect.any(Date),
    }) }));
    expect(tx.reconciliation_runs.update).toHaveBeenCalledTimes(1);
    expect(tx.debt_accounts.updateMany).not.toHaveBeenCalled();
  });

  it('excludes cancelled sources from the waiting queue and Final reads', async () => {
    const { repo, tx } = setup();
    tx.reconciliation_runs.findMany.mockResolvedValue([]);
    await repo.listSubmittedBranchRuns('WU', 'branch-1');
    await repo.getBranchRunsForFinal('WU', [input.runId], input.userId);
    for (const [query] of tx.reconciliation_runs.findMany.mock.calls as any) {
      expect(query.where.status).toEqual({ not: 'CANCELLED' });
      expect(query.where.final_targets).toEqual({ none: {} });
    }
  });

  it('retains cancelled sheets and their reasons in branch history', async () => {
    const { repo, tx } = setup({ status: 'CANCELLED', cancellation_reason: input.reason });
    const runs = await repo.listRuns('branch-1', 'WU');
    expect(tx.reconciliation_runs.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { branch_id: 'branch-1', provider: 'WU', run_no: { not: { startsWith: 'PEND-' } } },
    }));
    expect(runs[0]).toEqual(expect.objectContaining({ status: 'CANCELLED', cancellationReason: input.reason, canCancel: false }));
  });
});
