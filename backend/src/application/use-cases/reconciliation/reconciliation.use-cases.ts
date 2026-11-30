// Use Cases: Đối chiếu Journal
// Layer: Application
//
// Phân quyền:
//   - STAFF (chi nhánh): upload Journal + chạy đối chiếu cho CHÍNH chi nhánh của mình,
//     xem lịch sử/chi tiết của chi nhánh mình.
//   - ADMIN/MANAGER (GĐ/KTTH): chọn các bản chi nhánh đã gửi để tạo bản cuối toàn công ty.
//   - AUDITOR: chỉ xem.

import { Injectable, Inject, BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { IReconciliationRepository } from '../../../domain/repositories/reconciliation.repository';
import {
  reconcile, isValidReconciliationCode, normalizeReconciliationCode,
} from '../../../domain/entities/reconciliation.entity';
import { UserRole } from '../../../domain/entities/user.entity';
import type { RunReconciliationDto } from '../../dtos/reconciliation/reconciliation.dto';
import { toVietnamBusinessDate } from '../../../infrastructure/database/business-date';
import { NotificationService } from '../../../infrastructure/notifications/notification.service';
import { ReconciliationMoneyError } from '../../../domain/entities/reconciliation-money';

function checkedReconcile(...args: Parameters<typeof reconcile>): ReturnType<typeof reconcile> {
  try {
    return reconcile(...args);
  } catch (error) {
    if (error instanceof ReconciliationMoneyError) {
      throw new BadRequestException({ code: 'RECONCILIATION_INVALID_AMOUNT', message: error.message });
    }
    throw error;
  }
}

export interface ReconActor {
  id: string;
  role: UserRole;
  branchId?: string | null;
}

// STAFF luôn bị ép về chi nhánh của mình; role toàn cục dùng branchId truyền vào (nếu có).
export function resolveBranchScope(actor: ReconActor, requestedBranchId?: string): string | undefined {
  if (actor.role !== UserRole.STAFF) return requestedBranchId;
  if (!actor.branchId) throw new ForbiddenException('Tài khoản chi nhánh chưa được gán chi nhánh');
  if (requestedBranchId && requestedBranchId !== actor.branchId) {
    throw new ForbiddenException('Chỉ được đối chiếu Journal của chi nhánh mình');
  }
  return actor.branchId;
}

@Injectable()
export class RunReconciliationUseCase {
  constructor(
    @Inject('IReconciliationRepository') private readonly repo: IReconciliationRepository,
  ) {}

  async execute(dto: RunReconciliationDto, actor: ReconActor) {
    const branchId = resolveBranchScope(actor, dto.branchId);
    if (!branchId) {
      throw new BadRequestException(`Journal ${dto.provider} phải chọn chi nhánh`);
    }
    if (actor.role !== UserRole.STAFF) {
      throw new BadRequestException(`GĐ/KTTH tạo bản ${dto.provider} cuối từ các bản chi nhánh đã gửi`);
    }
    const dateFromText = dto.dateFrom ?? dto.businessDate;
    const dateToText = dto.dateTo ?? dto.businessDate;
    if (!dateFromText || !dateToText) {
      throw new BadRequestException('Phải chọn đầy đủ khoảng ngày đối chiếu');
    }
    const dateFrom = toVietnamBusinessDate(new Date(`${dateFromText}T00:00:00+07:00`));
    const dateTo = toVietnamBusinessDate(new Date(`${dateToText}T00:00:00+07:00`));
    if (dateFrom > dateTo) {
      throw new BadRequestException('Ngày bắt đầu không được sau ngày kết thúc');
    }
    const businessDate = dateTo;
    const scope: 'BRANCH' = 'BRANCH';
    const rows = dto.rows.map((row) => ({
      ...row,
      code: normalizeReconciliationCode(row.code),
      currencyCode: row.currencyCode ?? 'USD',
      branchId,
    }));
    const invalidCodes = rows.filter((row) => !isValidReconciliationCode(row.code, dto.provider as 'WU' | 'MG'));
    if (invalidCodes.length > 0) {
      throw new BadRequestException(
        `${dto.provider === 'WU' ? 'MTCN' : 'Reference Number'} không đúng định dạng: ${invalidCodes.map((row) => row.code || '(trống)').join(', ')}`,
      );
    }
    const currencies = new Set(rows.map((row) => row.currencyCode));
    if (currencies.size > 1) {
      throw new BadRequestException('Mỗi lần đối chiếu chỉ được dùng một loại tiền');
    }
    const currencyCode = rows[0]?.currencyCode ?? dto.currencyCode;
    if (!currencyCode) {
      throw new BadRequestException('Journal không có dòng phải chọn loại tiền USD hoặc VND');
    }
    if (dto.currencyCode && dto.currencyCode !== currencyCode) {
      throw new BadRequestException('Loại tiền đối chiếu không khớp các dòng Journal');
    }
    const providerSystem = await this.repo.listSystemTxByProvider(dto.provider, dateFrom, dateTo, branchId);
    const system = providerSystem.filter((item) => item.currencyCode === currencyCode);
    assertUniqueCompletedReferences(system, dto.provider as 'WU' | 'MG');
    const result = checkedReconcile(system, rows);
    annotatePaidCurrencyMismatches(result, providerSystem);
    const run = await this.repo.saveRun({
      provider: dto.provider,
      businessDate,
      dateFrom,
      dateTo,
      scope,
      branchId,
      currencyCode,
      result,
      createdByUserId: actor.id,
      stage: 'BRANCH',
      postFinancial: false,
      submitForFinal: true,
    });
    // Chạy từ Journal chi nhánh gửi lên -> đánh dấu Journal đó đã duyệt
    if (dto.pendingJournalId) {
      await this.repo.updatePendingJournalStatus(dto.pendingJournalId, 'APPROVED', actor.id);
    }
    return run;
  }
}

@Injectable()
export class SubmitBranchRunUseCase {
  constructor(
    @Inject('IReconciliationRepository') private readonly repo: IReconciliationRepository,
    private readonly notifications: NotificationService,
  ) {}

  async execute(provider: 'WU' | 'MG', runId: string, actor: ReconActor) {
    if (actor.role !== UserRole.STAFF || !actor.branchId) {
      throw new ForbiddenException(`Chỉ nhân viên chi nhánh được gửi bản đối chiếu ${provider}`);
    }
    const run = await this.repo.findRun(runId);
    if (!run || run.provider !== provider || run.stage !== 'BRANCH') {
      throw new NotFoundException(`Không tìm thấy bản đối chiếu ${provider} chi nhánh`);
    }
    if (run.branchId !== actor.branchId) {
      throw new ForbiddenException('Không được gửi bản đối chiếu của chi nhánh khác');
    }
    if (run.submittedAt) throw new BadRequestException('Bản đối chiếu này đã được gửi');
    const submitted = await this.repo.submitBranchRun(provider, runId, actor.id);
    await this.notifications.notifyUsers({
      title: `Bản đối chiếu ${provider} chờ tổng hợp`,
      body: `${submitted.branchCode ?? 'Chi nhánh'} đã gửi ${submitted.runNo}, kỳ ${periodLabel(submitted.dateFrom, submitted.dateTo)}, ${submitted.currencyCode}.`,
      sourceType: `${provider}_BRANCH_RECON_SUBMITTED`,
      sourceId: submitted.id,
    }, { roles: ['ADMIN', 'MANAGER'] });
    return submitted;
  }
}

@Injectable()
export class CancelBranchRunUseCase {
  constructor(@Inject('IReconciliationRepository') private readonly repo: IReconciliationRepository) {}

  async execute(runId: string, reason: string, actor: ReconActor) {
    if (![UserRole.ADMIN, UserRole.MANAGER, UserRole.STAFF].includes(actor.role)) {
      throw new ForbiddenException('Không có quyền hủy bản đối chiếu chi nhánh');
    }
    const trimmedReason = reason.trim();
    if (!trimmedReason || trimmedReason.length > 500) {
      throw new BadRequestException('Nhập lý do hủy từ 1 đến 500 ký tự');
    }
    return this.repo.cancelBranchRun({
      runId, reason: trimmedReason, userId: actor.id,
      branchId: resolveBranchScope(actor),
    });
  }
}

@Injectable()
export class ListSubmittedBranchRunsUseCase {
  constructor(@Inject('IReconciliationRepository') private readonly repo: IReconciliationRepository) {}
  execute(provider: 'WU' | 'MG', branchId?: string) {
    return this.repo.listSubmittedBranchRuns(provider, branchId);
  }
}

@Injectable()
export class CreateProviderFinalRunUseCase {
  constructor(@Inject('IReconciliationRepository') private readonly repo: IReconciliationRepository) {}

  async execute(provider: 'WU' | 'MG', branchRunIds: string[], actor: ReconActor) {
    if (![UserRole.ADMIN, UserRole.MANAGER].includes(actor.role)) {
      throw new ForbiddenException(`Chỉ GĐ/KTTH được tạo bản đối chiếu ${provider} cuối`);
    }
    const uniqueIds = [...new Set(branchRunIds)];
    const sources = await this.repo.getBranchRunsForFinal(provider, uniqueIds, actor.id);
    if (sources.length !== uniqueIds.length) {
      throw new BadRequestException('Có bản chi nhánh không tồn tại hoặc đã được tổng hợp');
    }
    const first = sources[0];
    if (!first) throw new BadRequestException('Chọn ít nhất một bản đối chiếu chi nhánh');
    const dateFromKey = first.summary.dateFrom.toISOString().slice(0, 10);
    const dateToKey = first.summary.dateTo.toISOString().slice(0, 10);
    const currencyCode = first.summary.currencyCode as 'USD' | 'VND';
    if (sources.some((source) =>
      source.summary.dateFrom.toISOString().slice(0, 10) !== dateFromKey
      || source.summary.dateTo.toISOString().slice(0, 10) !== dateToKey
      || source.summary.currencyCode !== currencyCode
      || !source.summary.submittedAt)) {
      throw new BadRequestException('Các bản được chọn phải cùng khoảng ngày, cùng loại tiền và đã được gửi');
    }
    const branchIds = sources.map((source) => source.summary.branchId).filter((id): id is string => Boolean(id));
    if (new Set(branchIds).size !== branchIds.length) {
      throw new BadRequestException('Mỗi chi nhánh chỉ được chọn một bản cho cùng khoảng ngày và loại tiền');
    }
    const rows = sources.flatMap((source) => source.rows.map((row) => ({
      ...row,
      code: normalizeReconciliationCode(row.code),
      customerName: row.customerName ?? undefined,
    })));
    const providerSystem = await this.repo.listSystemTxByProvider(
      provider,
      first.summary.dateFrom,
      first.summary.dateTo,
      undefined,
      actor.id,
    );
    const system = providerSystem.filter((item) => item.currencyCode === currencyCode);
    assertUniqueCompletedReferences(system, provider);
    // Final là đối chiếu toàn công ty. MTCN/Reference đã duy nhất trên các giao
    // dịch COMPLETED, nên Journal của một chi nhánh có thể ghép đúng giao dịch
    // thuộc chi nhánh khác; công nợ vẫn được ghi về chi nhánh của giao dịch gốc.
    const result = checkedReconcile(system, rows, { matchByBranch: false, preservePreviousMatches: true });
    annotatePaidCurrencyMismatches(result, providerSystem);
    const matchedTransactionIds = new Set(result.items
      .filter((item) => item.status === 'MATCHED' && item.transactionId)
      .map((item) => item.transactionId));
    const hasMatchedTransactions = matchedTransactionIds.size > 0;
    const hasNoActivity = result.totalCount === 0;
    return this.repo.saveRun({
      provider, businessDate: first.summary.dateTo,
      dateFrom: first.summary.dateFrom, dateTo: first.summary.dateTo,
      scope: 'COMPANY', currencyCode,
      result, createdByUserId: actor.id, stage: 'FINAL',
      // Final rỗng hợp lệ vẫn được chốt nhưng không tạo hay cập nhật công nợ.
      postFinancial: hasMatchedTransactions || hasNoActivity,
      // Bản chi nhánh chỉ được dùng cho một lần đối chiếu Final. Nếu Final lệch,
      // chi nhánh sửa giao dịch rồi tạo và gửi một bản đối chiếu chi nhánh mới.
      sourceRunIds: uniqueIds,
    });
  }
}

function annotatePaidCurrencyMismatches(
  result: ReturnType<typeof reconcile>,
  system: Array<{ code: string; currencyCode: string }>,
): void {
  const systemCurrencyByCode = new Map<string, Set<string>>();
  for (const transaction of system) {
    const code = normalizeReconciliationCode(transaction.code);
    const currencies = systemCurrencyByCode.get(code) ?? new Set<string>();
    currencies.add(transaction.currencyCode);
    systemCurrencyByCode.set(code, currencies);
  }
  for (const item of result.items) {
    if (item.status !== 'MISSING_IN_SYSTEM') continue;
    const otherCurrencies = [...(systemCurrencyByCode.get(normalizeReconciliationCode(item.code)) ?? [])]
      .filter((currency) => currency !== item.currencyCode);
    if (otherCurrencies.length > 0) {
      item.note = `Sai Paid Currency: Journal ${item.currencyCode}, giao dịch ${otherCurrencies.join('/')}`;
    }
  }
}

function periodLabel(dateFrom: Date, dateTo: Date): string {
  const from = dateFrom.toISOString().slice(0, 10);
  const to = dateTo.toISOString().slice(0, 10);
  return from === to ? from : `${from} - ${to}`;
}

function assertUniqueCompletedReferences(
  transactions: Array<{ code: string; currencyCode: string }>,
  provider: 'WU' | 'MG',
): void {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const transaction of transactions) {
    const code = normalizeReconciliationCode(transaction.code);
    const key = `${code}::${transaction.currencyCode}`;
    if (seen.has(key)) duplicates.add(code);
    seen.add(key);
  }
  if (duplicates.size > 0) {
    throw new BadRequestException(
      `Dữ liệu hệ thống có ${provider === 'WU' ? 'MTCN' : 'Reference Number'} COMPLETED bị trùng: ${[...duplicates].join(', ')}. Cần xử lý dữ liệu trước khi đối chiếu.`,
    );
  }
}

@Injectable()
export class ListReconciliationUseCase {
  constructor(
    @Inject('IReconciliationRepository') private readonly repo: IReconciliationRepository,
  ) {}
  runs(actor: ReconActor, branchId?: string, provider?: 'WU' | 'MG') {
    return this.repo.listRuns(resolveBranchScope(actor, branchId), provider);
  }
  async items(actor: ReconActor, runId: string) {
    const run = await this.repo.findRun(runId);
    if (!run) throw new NotFoundException('Không tìm thấy lần đối chiếu');
    if (actor.role === UserRole.STAFF && run.branchId !== actor.branchId) {
      throw new ForbiddenException('Không được xem đối chiếu của chi nhánh khác');
    }
    return this.repo.getItems(runId);
  }
  // F9.1 — đối chiếu quỹ hệ thống vs kiểm quỹ thực tế
  fundReconciliation(branchId?: string) {
    return this.repo.fundReconciliation(branchId);
  }
}

// ---- Luồng chi nhánh (DongDav6): STAFF upload Journal -> lưu chờ KTTH duyệt -> thông báo ----
@Injectable()
export class UploadJournalUseCase {
  constructor(
    @Inject('IReconciliationRepository') private readonly repo: IReconciliationRepository,
    private readonly notifications: NotificationService,
  ) {}

  async execute(
    parsedRows: Array<{ code: string; amount: number; currencyCode?: string; branchId?: string; customerName?: string }>,
    provider: 'WU' | 'MG',
    businessDateStr: string,
    actor: ReconActor,
    requestedBranchId?: string,
  ) {
    if (!businessDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(businessDateStr)) {
      throw new BadRequestException('businessDate phải có định dạng YYYY-MM-DD');
    }
    const branchId = resolveBranchScope(actor, requestedBranchId);
    if (!branchId) throw new BadRequestException('Upload Journal tại chi nhánh phải xác định chi nhánh');
    if (!parsedRows.length) throw new BadRequestException('File Journal không có dòng hợp lệ nào');
    const businessDate = toVietnamBusinessDate(new Date(`${businessDateStr}T00:00:00+07:00`));
    const rows = parsedRows.map((row) => ({
      code: normalizeReconciliationCode(row.code),
      amount: row.amount,
      currencyCode: (row.currencyCode ?? 'USD') as 'USD' | 'VND',
      branchId,
      customerName: row.customerName,
    }));
    const invalidCodes = rows.filter((row) => !isValidReconciliationCode(row.code, provider));
    if (invalidCodes.length > 0) {
      throw new BadRequestException(
        `${provider === 'WU' ? 'MTCN' : 'Reference Number'} không đúng định dạng: ${invalidCodes.map((row) => row.code || '(trống)').join(', ')}`,
      );
    }

    const pending = await this.repo.savePendingJournal({
      provider, businessDate, branchId, rows, createdByUserId: actor.id,
    });

    await this.notifications.notifyUsers({
      title: `Journal ${provider} chờ đối chiếu`,
      body: `Chi nhánh đã upload ${rows.length} dòng Journal ${provider} ngày ${businessDateStr}. Vui lòng vào Đối chiếu để duyệt.`,
      sourceType: 'JOURNAL_PENDING_REVIEW',
      sourceId: pending.id,
    }, { roles: ['ADMIN', 'MANAGER'] });

    return pending;
  }
}

// KTTH/GĐ xem danh sách journal chờ duyệt (gom theo chi nhánh)
@Injectable()
export class ListPendingJournalsUseCase {
  constructor(
    @Inject('IReconciliationRepository') private readonly repo: IReconciliationRepository,
  ) {}
  list(actor: ReconActor, branchId?: string, provider?: 'WU' | 'MG') {
    return this.repo.listPendingJournals(resolveBranchScope(actor, branchId), provider);
  }
  async getDetail(actor: ReconActor, id: string) {
    const detail = await this.repo.getPendingJournal(id);
    if (!detail) throw new NotFoundException('Không tìm thấy Journal chờ duyệt');
    if (actor.role === UserRole.STAFF && detail.summary.branchId !== actor.branchId) {
      throw new ForbiddenException('Không được xem Journal của chi nhánh khác');
    }
    return detail;
  }
  // KTTH/GĐ từ chối Journal chi nhánh gửi (file sai ngày, sai chi nhánh...)
  async reject(actor: ReconActor, id: string, _reason?: string) {
    const ok = await this.repo.updatePendingJournalStatus(id, 'REJECTED', actor.id);
    if (!ok) throw new NotFoundException('Journal chờ duyệt không tồn tại hoặc đã được xử lý');
    return { id, status: 'REJECTED' as const };
  }
}
