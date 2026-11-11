// Prisma Branch Repository
// Layer: Infrastructure

import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import {
  BranchRef, CreateBranchInput, IBranchRepository,
} from '../../../domain/repositories/branch.repository';
import { canonicalFundAccount } from '../../../domain/entities/fund-account';
import { FOREIGN_CURRENCIES } from '../../../domain/entities/currency';
import { rethrowRecycleBinDeleteError } from '../recycle-bin';

const FUND_A_CURRENCIES = FOREIGN_CURRENCIES.filter((currency) => currency !== 'USD');

@Injectable()
export class PrismaBranchRepository implements IBranchRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<BranchRef[]> {
    const rows = await this.prisma.branch.findMany({
      where: { status: 'ACTIVE' },
      orderBy: [{ type: 'asc' }, { code: 'asc' }],
    });
    return rows.map(toBranchRef);
  }

  async create(input: CreateBranchInput): Promise<BranchRef> {
    const headOffice = await this.prisma.branch.findFirst({
      where: { type: 'HEAD_OFFICE', status: 'ACTIVE' },
      select: { company_id: true },
    });
    if (!headOffice) throw new BadRequestException('Chưa cấu hình Hội sở (HO)');

    try {
      const branch = await this.prisma.$transaction(async (tx) => {
        const created = await tx.branch.create({
          data: {
            company_id: headOffice.company_id,
            code: input.code.trim().toUpperCase(),
            name: input.name.trim(),
            type: 'BRANCH',
            address: input.address?.trim() || null,
            phone: input.phone?.trim() || null,
          },
        });
        await tx.fund_accounts.createMany({
          data: [
            {
              branch_id: created.id,
              code: 'CASH_VND',
              name: 'Quỹ tiền mặt VND',
              account_type: 'CASH',
              currency_code: 'VND',
            },
            {
              branch_id: created.id,
              code: 'CASH_USD',
              name: 'Quỹ tiền mặt USD',
              account_type: 'CASH',
              currency_code: 'USD',
            },
            ...FUND_A_CURRENCIES.map((currency) => {
              const identity = canonicalFundAccount(currency);
              return {
                branch_id: created.id,
                code: identity.code,
                name: identity.name,
                account_type: identity.accountType,
                currency_code: currency,
              };
            }),
          ],
        });
        return created;
      });
      return toBranchRef(branch);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Mã chi nhánh đã tồn tại');
      }
      throw error;
    }
  }

  async listInactive(): Promise<BranchRef[]> {
    const rows = await this.prisma.branch.findMany({
      where: { status: 'INACTIVE' }, orderBy: { code: 'asc' },
    });
    return rows.map(toBranchRef);
  }

  async restore(id: string): Promise<BranchRef> {
    const result = await this.prisma.branch.updateMany({
      where: { id, status: 'INACTIVE' }, data: { status: 'ACTIVE' },
    });
    if (!result.count) throw new BadRequestException('Chi nhánh không tồn tại hoặc không nằm trong thùng rác');
    return toBranchRef(await this.prisma.branch.findUniqueOrThrow({ where: { id } }));
  }

  async deleteInactive(id: string): Promise<void> {
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM branches WHERE id = ${id}::uuid FOR UPDATE`;
        const branch = await tx.branch.findUnique({ where: { id } });
        if (!branch) throw new NotFoundException('Không tìm thấy chi nhánh');
        if (branch.type === 'HEAD_OFFICE' || branch.status !== 'INACTIVE') {
          throw new BadRequestException('Chỉ được xóa chi nhánh thường đã vô hiệu hóa');
        }
        if (await tx.auth_sessions.count({ where: { branch_id: id } })) {
          throw new BadRequestException('Chi nhánh đã có lịch sử đăng nhập. Chỉ được giữ trong thùng rác hoặc phục hồi.');
        }
        // Empty fund accounts are provisioned when a branch is created. Foreign
        // keys reject their deletion if any ledger/count/transfer has used them.
        await tx.fund_accounts.deleteMany({ where: { branch_id: id } });
        await tx.branch.delete({ where: { id } });
      });
    } catch (error) {
      rethrowRecycleBinDeleteError(error);
    }
  }

  async deactivate(id: string): Promise<BranchRef> {
    const branch = await this.prisma.branch.findUnique({ where: { id } });
    if (!branch) throw new NotFoundException('Không tìm thấy chi nhánh');
    if (branch.type === 'HEAD_OFFICE') throw new BadRequestException('Không thể vô hiệu hóa Hội sở');
    const updated = await this.prisma.branch.update({
      where: { id },
      data: { status: 'INACTIVE' },
    });
    return toBranchRef(updated);
  }
}

function toBranchRef(row: any): BranchRef {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    type: row.type,
    address: row.address ?? null,
    phone: row.phone ?? null,
  };
}
