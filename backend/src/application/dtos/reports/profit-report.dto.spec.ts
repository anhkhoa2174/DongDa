import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { ProfitReportQueryDto } from './profit-report.dto';

// Cùng cấu hình ValidationPipe với main.ts
const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
const parse = (query: Record<string, unknown>) =>
  pipe.transform(query, { type: 'query', metatype: ProfitReportQueryDto }) as Promise<ProfitReportQueryDto>;

const A = '6f1f6c1e-2b3c-4d5e-8f90-1a2b3c4d5e6f';
const B = '7a2b3c4d-5e6f-4a1b-9c2d-3e4f5a6b7c8d';

describe('ProfitReportQueryDto', () => {
  it('bỏ trống chi nhánh = toàn hệ thống', async () => {
    const dto = await parse({ dateFrom: '2026-12-01', dateTo: '2026-12-31' });
    expect(dto.branchIds).toBeUndefined();
  });

  it('nhận danh sách chi nhánh dạng "a,b" hoặc lặp tham số', async () => {
    expect((await parse({ branchIds: `${A},${B}`, dateFrom: '2026-12-01', dateTo: '2026-12-01' })).branchIds).toEqual([A, B]);
    expect((await parse({ branchIds: [A, B], dateFrom: '2026-12-01', dateTo: '2026-12-01' })).branchIds).toEqual([A, B]);
    expect((await parse({ branchIds: A, dateFrom: '2026-12-01', dateTo: '2026-12-01' })).branchIds).toEqual([A]);
  });

  it('chặn id chi nhánh sai, thiếu ngày, tham số lạ', async () => {
    await expect(parse({ branchIds: 'abc', dateFrom: '2026-12-01', dateTo: '2026-12-01' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(parse({ dateFrom: '2026-12-01' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(parse({ dateFrom: '2026-12-01', dateTo: '2026-12-01', foo: 1 })).rejects.toBeInstanceOf(BadRequestException);
  });
});
