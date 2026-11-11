import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaBankRepository } from './prisma-bank.repository';
import { PrismaBranchRepository } from './prisma-branch.repository';
import { PrismaUserRepository } from './prisma-user.repository';
import { BankController } from '../../../interfaces/http/controllers/bank.controller';
import { BranchController } from '../../../interfaces/http/controllers/branch.controller';
import { UserController } from '../../../interfaces/http/controllers/auth.controller';
import { ROLES_KEY } from '../../../interfaces/http/guards/roles.guard';

describe('recycle bin safety', () => {
  const transaction = (tx: unknown) => ({ $transaction: jest.fn((fn) => fn(tx)) });
  const foreignKeyError = () => new Prisma.PrismaClientKnownRequestError('referenced', { code: 'P2003', clientVersion: '5' });

  it('restores a branch by changing only its status', async () => {
    const prisma = { branch: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'b', code: 'B', name: 'Branch', type: 'BRANCH' }),
    } };
    await new PrismaBranchRepository(prisma as any).restore('b');
    expect(prisma.branch.updateMany).toHaveBeenCalledWith({ where: { id: 'b', status: 'INACTIVE' }, data: { status: 'ACTIVE' } });
  });

  it('does not restore a missing or active branch', async () => {
    const prisma = { branch: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) } };
    await expect(new PrismaBranchRepository(prisma as any).restore('b')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('protects head office from permanent deletion', async () => {
    const tx = { $queryRaw: jest.fn(), branch: { findUnique: jest.fn().mockResolvedValue({ type: 'HEAD_OFFICE', status: 'INACTIVE' }), delete: jest.fn() } };
    await expect(new PrismaBranchRepository(transaction(tx) as any).deleteInactive('b')).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.branch.delete).not.toHaveBeenCalled();
  });

  it('blocks deletion of a branch whose fund accounts have history', async () => {
    const tx = { $queryRaw: jest.fn(), auth_sessions: { count: jest.fn().mockResolvedValue(0) }, branch: { findUnique: jest.fn().mockResolvedValue({ type: 'BRANCH', status: 'INACTIVE' }), delete: jest.fn() }, fund_accounts: { deleteMany: jest.fn().mockRejectedValue(foreignKeyError()) } };
    await expect(new PrismaBranchRepository(transaction(tx) as any).deleteInactive('b')).rejects.toBeInstanceOf(ConflictException);
    expect(tx.branch.delete).not.toHaveBeenCalled();
  });

  it('blocks restoring bank accounts owned by an inactive branch', async () => {
    const tx = { $queryRaw: jest.fn(), bank_accounts: { findUnique: jest.fn().mockResolvedValue({ status: 'INACTIVE', branch_id: 'b' }), update: jest.fn() }, branch: { findUnique: jest.fn().mockResolvedValue({ status: 'INACTIVE' }) } };
    await expect(new PrismaBankRepository(transaction(tx) as any, {} as any).restoreAccount('a')).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.bank_accounts.update).not.toHaveBeenCalled();
  });

  it('rejects deleting bank accounts with nonzero balances even when inactive', async () => {
    const tx = { $queryRaw: jest.fn(), bank_accounts: { findUnique: jest.fn().mockResolvedValue({ status: 'INACTIVE', current_balance: 1, available_balance: 0 }), delete: jest.fn() } };
    await expect(new PrismaBankRepository(transaction(tx) as any, {} as any).deleteInactiveAccount('a')).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.bank_accounts.delete).not.toHaveBeenCalled();
  });

  it('rejects deleting zero-balance bank accounts referenced by transactions', async () => {
    const tx = { $queryRaw: jest.fn(), bank_accounts: { findUnique: jest.fn().mockResolvedValue({ status: 'INACTIVE', current_balance: 0, available_balance: 0 }), delete: jest.fn().mockRejectedValue(foreignKeyError()) } };
    await expect(new PrismaBankRepository(transaction(tx) as any, {} as any).deleteInactiveAccount('a')).rejects.toBeInstanceOf(ConflictException);
  });

  it('preserves user accounts that have logged in', async () => {
    const tx = { $queryRaw: jest.fn(), user: { findUnique: jest.fn().mockResolvedValue({ status: 'INACTIVE', user_roles: [], last_login_at: new Date() }), delete: jest.fn() } };
    await expect(new PrismaUserRepository(transaction(tx) as any).deleteInactive('u')).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.user.delete).not.toHaveBeenCalled();
  });

  it('preserves administrator accounts even if their status is inactive', async () => {
    const tx = { $queryRaw: jest.fn(), user: { findUnique: jest.fn().mockResolvedValue({ status: 'INACTIVE', user_roles: [{ roles: { code: 'ADMIN' } }] }), delete: jest.fn() } };
    await expect(new PrismaUserRepository(transaction(tx) as any).deleteInactive('u')).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.user.delete).not.toHaveBeenCalled();
  });

  it('restores a bank account without modifying its balances', async () => {
    const tx = { $queryRaw: jest.fn(), bank_accounts: { findUnique: jest.fn().mockResolvedValue({ status: 'INACTIVE', branch_id: 'b', bank_id: 'bank' }), update: jest.fn() }, branch: { findUnique: jest.fn().mockResolvedValue({ status: 'ACTIVE' }) }, banks: { findUnique: jest.fn().mockResolvedValue({ status: 'ACTIVE' }) } };
    const repo = new PrismaBankRepository(transaction(tx) as any, {} as any);
    jest.spyOn(repo, 'findAccount').mockResolvedValue({ id: 'a' } as any);
    await repo.restoreAccount('a');
    expect(tx.bank_accounts.update).toHaveBeenCalledWith({ where: { id: 'a' }, data: { status: 'ACTIVE', updated_at: expect.any(Date) } });
  });

  it('deletes only an unused inactive bank account', async () => {
    const tx = { $queryRaw: jest.fn(), bank_accounts: { findUnique: jest.fn().mockResolvedValue({ status: 'INACTIVE', current_balance: 0, available_balance: 0 }), delete: jest.fn() } };
    await new PrismaBankRepository(transaction(tx) as any, {} as any).deleteInactiveAccount('a');
    expect(tx.bank_accounts.delete).toHaveBeenCalledWith({ where: { id: 'a' } });
  });

  it('deletes empty provisioned funds with an unused inactive branch', async () => {
    const tx = { $queryRaw: jest.fn(), auth_sessions: { count: jest.fn().mockResolvedValue(0) }, branch: { findUnique: jest.fn().mockResolvedValue({ type: 'BRANCH', status: 'INACTIVE' }), delete: jest.fn() }, fund_accounts: { deleteMany: jest.fn() } };
    await new PrismaBranchRepository(transaction(tx) as any).deleteInactive('b');
    expect(tx.fund_accounts.deleteMany).toHaveBeenCalledWith({ where: { branch_id: 'b' } });
    expect(tx.branch.delete).toHaveBeenCalledWith({ where: { id: 'b' } });
  });

  it('deletes an unused inactive user and its unused employee record', async () => {
    const tx = { $queryRaw: jest.fn(), user: { findUnique: jest.fn().mockResolvedValue({ status: 'INACTIVE', user_roles: [], last_login_at: null, employee_id: 'e' }), delete: jest.fn() }, auth_sessions: { count: jest.fn().mockResolvedValue(0) }, employees: { delete: jest.fn() } };
    await new PrismaUserRepository(transaction(tx) as any).deleteInactive('u');
    expect(tx.user.delete).toHaveBeenCalledWith({ where: { id: 'u' } });
    expect(tx.employees.delete).toHaveBeenCalledWith({ where: { id: 'e' } });
  });

  it('does not enable users belonging to inactive branches', async () => {
    const current = { employee_id: 'e', employees: { branch_id: 'b' } };
    const tx = { branch: { findUnique: jest.fn().mockResolvedValue({ status: 'INACTIVE' }) }, user: { update: jest.fn() } };
    const prisma = { ...transaction(tx), user: { findUnique: jest.fn().mockResolvedValue(current) } };
    await expect(new PrismaUserRepository(prisma as any).update('u', { isActive: true })).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it('keeps bank trash management restricted to director/accountant', () => {
    for (const name of ['trash', 'restoreAccount', 'deleteInactiveAccount'] as const) {
      expect(Reflect.getMetadata(ROLES_KEY, BankController.prototype[name])).toEqual(['ADMIN', 'MANAGER']);
    }
  });

  it('keeps branch and user deletion restricted to the director', () => {
    for (const name of ['trash', 'restore', 'deleteInactive'] as const) {
      expect(Reflect.getMetadata(ROLES_KEY, BranchController.prototype[name])).toEqual(['ADMIN']);
    }
    expect(Reflect.getMetadata(ROLES_KEY, UserController.prototype.deleteInactiveUser)).toEqual(['ADMIN']);
  });
});
