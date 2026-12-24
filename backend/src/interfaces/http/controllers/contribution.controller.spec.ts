import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { ROLES_KEY } from '../guards/roles.guard';
import { UserRole } from '../../../domain/entities/user.entity';
import { BranchMonitoringController } from './branch-monitoring.controller';
import { ReportsController } from './reports.controller';

describe('Điểm tỷ lệ đóng góp — phân quyền API', () => {
  it('GET /reports/contribution (điểm cá nhân) chỉ cho ADMIN', () => {
    const roles = Reflect.getMetadata(ROLES_KEY, ReportsController.prototype.contribution);
    expect(roles).toEqual([UserRole.ADMIN]);
  });

  it('GET /reports/contribution chuyển kỳ/ngày xuống use case', async () => {
    const contribution = { execute: jest.fn().mockResolvedValue({}) };
    const controller = new ReportsController({} as any, {} as any, {} as any, contribution as any, {} as any);
    await controller.contribution({ period: 'month', date: '2026-12-10' });
    expect(contribution.execute).toHaveBeenCalledWith({ period: 'month', date: '2026-12-10' });
  });

  describe('GET /branch-monitoring/:branchId/contribution', () => {
    const makeController = () => {
      const contribution = { branchScore: jest.fn().mockResolvedValue({}) };
      return { controller: new BranchMonitoringController({} as any, contribution as any), contribution };
    };

    it('Staff chỉ xem được chi nhánh của mình', async () => {
      const { controller, contribution } = makeController();
      const req = { user: { role: UserRole.STAFF, branchId: 'a' } };
      await controller.getContribution(req, 'a', { period: 'day' });
      expect(contribution.branchScore).toHaveBeenCalledWith('a', { period: 'day', date: undefined });
      expect(() => controller.getContribution(req, 'b', { period: 'day' })).toThrow(ForbiddenException);
    });

    it('Admin xem được mọi chi nhánh', async () => {
      const { controller, contribution } = makeController();
      await controller.getContribution({ user: { role: UserRole.ADMIN } }, 'b', { period: 'year', date: '2026-12-10' });
      expect(contribution.branchScore).toHaveBeenCalledWith('b', { period: 'year', date: '2026-12-10' });
    });
  });
});
