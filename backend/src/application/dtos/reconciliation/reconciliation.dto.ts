// DTOs: Đối chiếu Journal
// Layer: Application

import { IsEnum, IsArray, ValidateNested, IsString, IsNumber, IsOptional, IsUUID, IsDateString, Min, ArrayMinSize, ArrayUnique, Length } from 'class-validator';
import { Transform, Type } from 'class-transformer';

export class JournalRowDto {
  @IsString()
  code: string; // MSKH / Reference Number

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  amount: number; // USD

  @IsOptional()
  @IsEnum(['USD', 'VND'] as any)
  currencyCode?: 'USD' | 'VND';

  @IsOptional()
  @IsUUID()
  branchId?: string;

  @IsOptional()
  @IsString()
  customerName?: string;
}

export class RunReconciliationDto {
  @IsEnum(['WU', 'MG'] as any, { message: 'provider phải WU/MG' })
  provider: string;

  @IsOptional()
  @IsDateString()
  businessDate?: string;

  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @IsOptional()
  @IsDateString()
  dateTo?: string;

  @IsOptional()
  @IsUUID()
  branchId?: string;

  @IsOptional()
  @IsEnum(['USD', 'VND'] as any, { message: 'currencyCode phải là USD hoặc VND' })
  currencyCode?: 'USD' | 'VND';

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => JournalRowDto)
  rows: JournalRowDto[];

  // KTTH chạy đối chiếu từ một Journal chi nhánh gửi lên -> sau khi chạy, Journal đó chuyển APPROVED
  @IsOptional()
  @IsUUID()
  pendingJournalId?: string;
}

// Chi nhánh gửi Journal (đã rà lại trên UI) về KTTH duyệt — không cần upload lại file
export class SubmitPendingJournalDto {
  @IsEnum(['WU', 'MG'] as any, { message: 'provider phải WU/MG' })
  provider: 'WU' | 'MG';

  @IsDateString()
  businessDate: string;

  @IsOptional()
  @IsUUID()
  branchId?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => JournalRowDto)
  rows: JournalRowDto[];
}

export class RejectPendingJournalDto {
  @IsOptional()
  @IsString()
  reason?: string;
}

export class CreateFinalReconciliationDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  branchRunIds: string[];
}

export class CancelBranchRunDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @Length(1, 500)
  reason: string;
}
