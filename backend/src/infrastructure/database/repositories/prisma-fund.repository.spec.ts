import { PrismaFundRepository } from './prisma-fund.repository';

describe('PrismaFundRepository movement history', () => {
  const date = new Date('2026-11-11T10:00:00Z');
  const cash = (id: string, number: string, type = 'CASH_IN', currency = 'USD') => ({
    id, movement_no: number, movement_type: type, currency_code: currency,
    branch_id: 'ho', amount: 100, status: 'POSTED', description: null,
    created_at: date, posted_at: date,
  });
  function setup() {
    const prisma = {
      cash_movements: { findMany: jest.fn().mockResolvedValue([]) },
      bank_balance_movements: { findMany: jest.fn().mockResolvedValue([]) },
      fund_transfers: { findMany: jest.fn().mockResolvedValue([]) },
      financial_idempotency_keys: { findMany: jest.fn().mockResolvedValue([]) },
    };
    return { prisma, repo: new PrismaFundRepository(prisma as any, {} as any) };
  }

  it('keeps multi-currency purchase rows in one task without changing amounts', async () => {
    const { prisma, repo } = setup();
    prisma.cash_movements.findMany.mockResolvedValue([
      cash('usd', 'QDA-MUA-123-456-01-IN'),
      cash('eur', 'QDA-MUA-123-456-02-IN', 'CASH_IN', 'EUR'),
      cash('vnd', 'QDA-MUA-123-456-OUT', 'CASH_OUT', 'VND'),
    ]);
    const result = await repo.listMovementHistory({ branchId: 'ho' });
    expect(new Set(result.map((row) => row.taskNo))).toEqual(new Set(['QDA-MUA-123-456']));
    expect(result.map((row) => row.kind)).toEqual(['RECEIPT', 'RECEIPT', 'EXPENSE']);
    expect(result.map((row) => row.amount)).toEqual([100, 100, 100]);
  });

  it('groups cash-only branch-visible refunds using exact batch movement IDs', async () => {
    const { prisma, repo } = setup();
    prisma.cash_movements.findMany.mockResolvedValue([
      { ...cash('cash1', 'ADV-SETTLE-CASH-123-1', 'CASH_OUT'), description: 'Hoàn tạm ứng CK DT-BM-100-1' },
      { ...cash('cash2', 'ADV-SETTLE-CASH-123-2', 'CASH_OUT'), description: 'Hoàn tạm ứng CK DT-BM-100-2 - ghi chú' },
    ]);
    prisma.bank_balance_movements.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'a1', movement_no: 'DT-BM-100-1' }, { id: 'a2', movement_no: 'DT-BM-100-2' }])
      .mockResolvedValueOnce([
        { id: 'r1', movement_type: 'ADVANCE_SETTLE', bank_reference: 'a1', movement_no: 'ADV-SETTLE-123-1' },
        { id: 'r2', movement_type: 'ADVANCE_SETTLE', bank_reference: 'a2', movement_no: 'ADV-SETTLE-123-2' },
      ]);
    prisma.financial_idempotency_keys.findMany.mockResolvedValue([{ id: 'batch', response: [{ id: 'r1' }, { id: 'r2' }] }]);
    const result = await repo.listMovementHistory({ branchId: 'ho' });
    expect(result).toHaveLength(2);
    expect(result.every((row) => row.taskNo === 'HOAN-UNG-batch')).toBe(true);
    expect(result.every((row) => row.branchId === 'ho')).toBe(true);
  });

  it('uses bank balance deltas and does not merge independent movements', async () => {
    const { prisma, repo } = setup();
    prisma.bank_balance_movements.findMany.mockResolvedValueOnce([
      { id: 'b1', movement_no: 'BM-123-01', movement_type: 'TRANSFER_OUT', balance_before: 100, balance_after: 0, branch_id: 'ho', currency_code: 'VND', amount: 100, status: 'POSTED', occurred_at: date },
      { id: 'b2', movement_no: 'BM-123-02', movement_type: 'TRANSFER_IN', balance_before: 0, balance_after: 100, branch_id: 'ho', currency_code: 'VND', amount: 100, status: 'POSTED', occurred_at: date },
    ]);
    const result = await repo.listMovementHistory({ branchId: 'ho' });
    expect(result.map((row) => row.kind)).toEqual(['EXPENSE', 'RECEIPT']);
    expect(new Set(result.map((row) => row.taskNo)).size).toBe(2);
  });
});
