// DTO: Báo cáo lợi nhuận
// Layer: Application

import { Transform } from 'class-transformer';
import { IsArray, IsDateString, IsOptional, IsUUID } from 'class-validator';

// branchIds nhận "a,b,c" hoặc lặp tham số (?branchIds=a&branchIds=b); bỏ trống = toàn hệ thống.
export class ProfitReportQueryDto {
  @IsOptional()
  @Transform(({ value }) => {
    if (value == null || value === '') return undefined;
    return (Array.isArray(value) ? value : String(value).split(','))
      .map((v: unknown) => String(v).trim())
      .filter(Boolean);
  })
  @IsArray()
  @IsUUID('all', { each: true })
  branchIds?: string[];

  @IsDateString()
  dateFrom!: string;

  @IsDateString()
  dateTo!: string;
}
