import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { RunReconciliationUseCase, ListReconciliationUseCase, CreateProviderFinalRunUseCase } from './reconciliation.use-cases';
import { UserRole } from '../../../domain/entities/user.entity';

const BRANCH_A = '00000000-0000-0000-0000-000000000001';
const BRANCH_B = '00000000-0000-0000-0000-000000000002';
const admin = { id: 'admin', role: UserRole.ADMIN, branchId: null };
const staffA = { id: 'staff-a', role: UserRole.STAFF, branchId: BRANCH_A };

function makeRepo() {
  return {
    listSystemTxByProvider: jest.fn().mockResolvedValue([]),
    saveRun: jest.fn().mockImplementation(async (input) => ({ id: 'run-1', ...input })),
    listRuns: jest.fn().mockResolvedValue([]),
    findRun: jest.fn(),
    getItems: jest.fn().mockResolvedValue([]),
    fundReconciliation: jest.fn(),
    getBranchRunsForFinal: jest.fn(),
    listSubmittedBranchRuns: jest.fn().mockResolvedValue([]),
  };
}

describe('RunReconciliationUseCase', () => {
  it.each([
    ['WU', '3910103502'],
    ['MG', 'AB12CD34'],
  ] as const)('%s reports an existing USD transaction uploaded in a VND Journal without matching or posting it', async (provider, code) => {
    const repo = makeRepo();
    repo.listSystemTxByProvider.mockResolvedValue([{
      code, amount: 193.11, currencyCode: 'USD', branchId: BRANCH_A,
      transactionId: 'usd-tx', customerName: 'PHUNG THANH LAN',
    }]);

    await new RunReconciliationUseCase(repo as any).execute({
      provider, businessDate: '2026-11-17', currencyCode: 'VND',
      rows: [{ code, amount: 193.11, currencyCode: 'VND', customerName: 'PHUNG THANH LAN' }],
    }, staffA);

    expect(repo.saveRun).toHaveBeenCalledWith(expect.objectContaining({
      currencyCode: 'VND', postFinancial: false,
      result: expect.objectContaining({
        matchedCount: 0,
        items: [expect.objectContaining({
          code, status: 'MISSING_IN_SYSTEM', currencyCode: 'VND',
          systemAmount: 0, journalAmount: 193.11,
          note: 'Sai Paid Currency: Journal VND, giao dịch USD',
        })],
      }),
    }));
  });

  it('matches the same USD reference and amount when the Journal uses USD', async () => {
    const repo = makeRepo();
    repo.listSystemTxByProvider.mockResolvedValue([{
      code: '3910103502', amount: 193.11, currencyCode: 'USD', branchId: BRANCH_A, transactionId: 'usd-tx',
    }]);
    await new RunReconciliationUseCase(repo as any).execute({
      provider: 'WU', businessDate: '2026-11-17', currencyCode: 'USD',
      rows: [{ code: '3910103502', amount: 193.11, currencyCode: 'USD' }],
    }, staffA);
    expect(repo.saveRun).toHaveBeenCalledWith(expect.objectContaining({
      result: expect.objectContaining({
        matchedCount: 1,
        items: [expect.objectContaining({ status: 'MATCHED', transactionId: 'usd-tx', currencyCode: 'USD' })],
      }),
    }));
  });

  it('ghi rõ dòng Journal trùng thay vì từ chối toàn bộ lần đối chiếu', async () => {
    const repo = makeRepo();
    const useCase = new RunReconciliationUseCase(repo as any);

    await useCase.execute({
      provider: 'MG',
      businessDate: '2026-08-01',
      rows: [
        { code: 'ab12cd34', amount: 100, currencyCode: 'USD', branchId: BRANCH_A },
        { code: 'AB12CD34', amount: 100, currencyCode: 'USD', branchId: BRANCH_A },
      ],
    }, staffA);
    expect(repo.listSystemTxByProvider).toHaveBeenCalled();
    expect(repo.saveRun).toHaveBeenCalledWith(expect.objectContaining({
      postFinancial: false,
      result: expect.objectContaining({
        items: expect.arrayContaining([
          expect.objectContaining({ code: 'AB12CD34', status: 'DUPLICATE_IN_JOURNAL' }),
        ]),
      }),
    }));
    const savedItems = repo.saveRun.mock.calls[0][0].result.items;
    expect(savedItems.find((item: any) => item.status === 'DUPLICATE_IN_JOURNAL')).not.toHaveProperty('transactionId');
  });

  it('STAFF luôn bị ép về chi nhánh của mình (kể cả MG) và không được chọn chi nhánh khác', async () => {
    const repo = makeRepo();
    const useCase = new RunReconciliationUseCase(repo as any);

    await useCase.execute({
      provider: 'MG', dateFrom: '2026-08-01', dateTo: '2026-08-03',
      rows: [{ code: 'AB12CD34', amount: 100, currencyCode: 'USD' }],
    }, staffA);
    expect(repo.listSystemTxByProvider).toHaveBeenCalledWith(
      'MG',
      new Date('2026-08-01T00:00:00.000Z'),
      new Date('2026-08-03T00:00:00.000Z'),
      BRANCH_A,
    );
    expect(repo.saveRun).toHaveBeenCalledWith(expect.objectContaining({
      provider: 'MG', scope: 'BRANCH', branchId: BRANCH_A,
      stage: 'BRANCH', postFinancial: false, submitForFinal: true,
      dateFrom: new Date('2026-08-01T00:00:00.000Z'),
      dateTo: new Date('2026-08-03T00:00:00.000Z'),
    }));

    await expect(useCase.execute({
      provider: 'WU', businessDate: '2026-08-01', branchId: BRANCH_B,
      rows: [{ code: '1234567890', amount: 100, currencyCode: 'USD' }],
    }, staffA)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('không cho đối chiếu khi ngày bắt đầu sau ngày kết thúc', async () => {
    const repo = makeRepo();
    const useCase = new RunReconciliationUseCase(repo as any);

    await expect(useCase.execute({
      provider: 'WU', dateFrom: '2026-08-03', dateTo: '2026-08-01',
      rows: [{ code: '1234567890', amount: 100, currencyCode: 'USD' }],
    }, staffA)).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.listSystemTxByProvider).not.toHaveBeenCalled();
    expect(repo.saveRun).not.toHaveBeenCalled();
  });

  it('GĐ/KTTH không chạy MG trực tiếp, phải chọn bản chi nhánh', async () => {
    const useCase = new RunReconciliationUseCase(makeRepo() as any);
    await expect(useCase.execute({
      provider: 'MG', businessDate: '2026-08-01', branchId: BRANCH_A,
      rows: [{ code: 'AB12CD34', amount: 100, currencyCode: 'USD' }],
    }, admin)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('STAFF tạo WU thành bản BRANCH và chưa ghi tài chính', async () => {
    const repo = makeRepo();
    const useCase = new RunReconciliationUseCase(repo as any);
    await useCase.execute({
      provider: 'WU', businessDate: '2026-08-01',
      rows: [{ code: '1234567890', amount: 100, currencyCode: 'USD' }],
    }, staffA);
    expect(repo.saveRun).toHaveBeenCalledWith(expect.objectContaining({
      provider: 'WU', stage: 'BRANCH', postFinancial: false, submitForFinal: true, branchId: BRANCH_A,
    }));
  });

  it('chuẩn hóa MTCN có dấu gạch trước khi đối chiếu', async () => {
    const repo = makeRepo();
    const useCase = new RunReconciliationUseCase(repo as any);
    await useCase.execute({
      provider: 'WU', businessDate: '2026-08-01',
      rows: [{ code: '633-775-1692', amount: 100, currencyCode: 'USD' }],
    }, staffA);

    expect(repo.saveRun).toHaveBeenCalledWith(expect.objectContaining({
      result: expect.objectContaining({
        items: expect.arrayContaining([expect.objectContaining({ code: '6337751692' })]),
      }),
    }));
  });

  it('GĐ/KTTH không chạy WU trực tiếp, phải chọn bản chi nhánh', async () => {
    const useCase = new RunReconciliationUseCase(makeRepo() as any);
    await expect(useCase.execute({
      provider: 'WU', businessDate: '2026-08-01', branchId: BRANCH_A,
      rows: [{ code: '1234567890', amount: 100, currencyCode: 'USD' }],
    }, admin)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('cho phép STAFF đối chiếu Journal rỗng khi đã chọn loại tiền', async () => {
    const repo = makeRepo();
    repo.listSystemTxByProvider.mockResolvedValue([{
      code: '1234567890',
      transactionId: 'tx-1',
      branchId: BRANCH_A,
      amount: 100,
      currencyCode: 'USD',
    }]);
    const useCase = new RunReconciliationUseCase(repo as any);

    await useCase.execute({
      provider: 'WU',
      businessDate: '2026-08-01',
      currencyCode: 'USD',
      rows: [],
    }, staffA);

    expect(repo.saveRun).toHaveBeenCalledWith(expect.objectContaining({
      currencyCode: 'USD',
      result: expect.objectContaining({
        matchedCount: 0,
        totalCount: 1,
        items: [expect.objectContaining({
          transactionId: 'tx-1',
          status: 'MISSING_IN_JOURNAL',
        })],
      }),
    }));
  });

  it('từ chối Journal rỗng nếu không xác định loại tiền', async () => {
    const repo = makeRepo();
    const useCase = new RunReconciliationUseCase(repo as any);

    await expect(useCase.execute({
      provider: 'WU',
      businessDate: '2026-08-01',
      rows: [],
    }, staffA)).rejects.toThrow('Journal không có dòng phải chọn loại tiền USD hoặc VND');
    expect(repo.saveRun).not.toHaveBeenCalled();
  });
});

describe('CreateProviderFinalRunUseCase', () => {
  function branchRun(id: string, branchId: string, provider: 'WU' | 'MG', businessDate: Date, code: string, amount = 100) {
    return {
      summary: {
        id, runNo: `RC-${id}`, provider, scope: 'BRANCH', branchId,
        branchCode: branchId === BRANCH_A ? 'A' : 'B', currencyCode: 'USD', businessDate,
        dateFrom: businessDate, dateTo: businessDate,
        status: 'MATCHED', stage: 'BRANCH', systemTotal: amount, journalTotal: amount,
        varianceTotal: 0, matchRate: 1, matchedCount: 1, totalCount: 1,
        createdAt: businessDate, submittedAt: businessDate,
      },
      rows: [{ code, amount, currencyCode: 'USD', branchId }],
    };
  }

  it.each(['WU', 'MG'] as const)('tạo bản FINAL %s từ các bản chi nhánh đã gửi và chỉ post khi khớp', async (provider) => {
    const repo = makeRepo();
    const businessDate = new Date('2026-08-01T00:00:00.000Z');
    const source = branchRun('run-a', BRANCH_A, provider, businessDate, provider === 'WU' ? '1234567890' : 'AB12CD34');
    repo.getBranchRunsForFinal.mockResolvedValue([source]);
    repo.listSubmittedBranchRuns.mockResolvedValue([source.summary]);
    repo.listSystemTxByProvider.mockResolvedValue([
      { code: source.rows[0].code, amount: 100, currencyCode: 'USD', branchId: BRANCH_A, transactionId: 'tx-1' },
    ]);
    const useCase = new CreateProviderFinalRunUseCase(repo as any);
    await useCase.execute(provider, ['run-a'], admin);
    expect(repo.saveRun).toHaveBeenCalledWith(expect.objectContaining({
      provider, stage: 'FINAL', postFinancial: true, sourceRunIds: ['run-a'], scope: 'COMPANY',
    }));
  });

  it.each([1, 2, 3, 4, 5])('đối chiếu Final WU chính xác khi chọn %i chi nhánh', async (branchCount) => {
    const repo = makeRepo();
    const businessDate = new Date('2026-09-15T00:00:00.000Z');
    const sources = Array.from({ length: branchCount }, (_, index) => {
      const branchId = `00000000-0000-0000-0000-${String(index + 1).padStart(12, '0')}`;
      const code = String(1_000_000_000 + index);
      return branchRun(`run-${index + 1}`, branchId, 'WU', businessDate, code, 100 + index);
    });
    repo.getBranchRunsForFinal.mockResolvedValue(sources);
    repo.listSystemTxByProvider.mockResolvedValue(sources.map((source, index) => ({
      code: source.rows[0].code,
      amount: source.rows[0].amount,
      currencyCode: 'USD',
      branchId: source.summary.branchId,
      transactionId: `tx-${index + 1}`,
    })));

    const useCase = new CreateProviderFinalRunUseCase(repo as any);
    await useCase.execute('WU', sources.map((source) => source.summary.id), admin);

    expect(repo.saveRun).toHaveBeenCalledWith(expect.objectContaining({
      postFinancial: true,
      sourceRunIds: sources.map((source) => source.summary.id),
      result: expect.objectContaining({
        matchedCount: branchCount,
        totalCount: branchCount,
        matchRate: 1,
      }),
    }));
  });

  it('không sinh dòng giả cho các chi nhánh không có cả giao dịch lẫn Journal', async () => {
    const repo = makeRepo();
    const businessDate = new Date('2026-09-15T00:00:00.000Z');
    const sources = Array.from({ length: 5 }, (_, index) => {
      const branchId = `00000000-0000-0000-0000-${String(index + 1).padStart(12, '0')}`;
      const source = branchRun(`run-${index + 1}`, branchId, 'WU', businessDate, String(2_000_000_000 + index));
      if (index >= 2) {
        source.rows = [];
        source.summary.systemTotal = 0;
        source.summary.journalTotal = 0;
        source.summary.matchedCount = 0;
        source.summary.totalCount = 0;
      }
      return source;
    });
    repo.getBranchRunsForFinal.mockResolvedValue(sources);
    repo.listSystemTxByProvider.mockResolvedValue(sources.slice(0, 2).map((source, index) => ({
      code: source.rows[0].code,
      amount: source.rows[0].amount,
      currencyCode: 'USD',
      branchId: source.summary.branchId,
      transactionId: `tx-${index + 1}`,
    })));

    await new CreateProviderFinalRunUseCase(repo as any).execute(
      'WU',
      sources.map((source) => source.summary.id),
      admin,
    );

    expect(repo.saveRun).toHaveBeenCalledWith(expect.objectContaining({
      postFinancial: true,
      result: expect.objectContaining({ matchedCount: 2, totalCount: 2, matchRate: 1 }),
    }));
  });

  it('chỉ tiêu thụ bản được tick nhưng vẫn hiển thị giao dịch từ chi nhánh chưa chọn', async () => {
    const repo = makeRepo();
    const businessDate = new Date('2026-08-01T00:00:00.000Z');
    const runA = branchRun('run-a', BRANCH_A, 'WU', businessDate, '1234567890');
    const runB = branchRun('run-b', BRANCH_B, 'WU', businessDate, '0987654321');
    repo.getBranchRunsForFinal.mockResolvedValue([runA]);
    repo.listSubmittedBranchRuns.mockResolvedValue([runA.summary, runB.summary]);
    repo.listSystemTxByProvider.mockResolvedValue([
      { code: '1234567890', amount: 100, currencyCode: 'USD', branchId: BRANCH_A, transactionId: 'tx-a' },
      { code: '0987654321', amount: 100, currencyCode: 'USD', branchId: BRANCH_B, transactionId: 'tx-b' },
    ]);

    const useCase = new CreateProviderFinalRunUseCase(repo as any);
    await useCase.execute('WU', ['run-a'], admin);

    expect(repo.saveRun).toHaveBeenCalledWith(expect.objectContaining({
      sourceRunIds: ['run-a'],
      postFinancial: true,
      result: expect.objectContaining({
        matchedCount: 1,
        totalCount: 2,
        items: [expect.objectContaining({ transactionId: 'tx-a', status: 'MATCHED' }), expect.objectContaining({ transactionId: 'tx-b', status: 'MISSING_IN_JOURNAL' })],
      }),
    }));
  });

  it('chốt Final WU không phát sinh khi bản chi nhánh và hệ thống đều không có dòng', async () => {
    const repo = makeRepo();
    const businessDate = new Date('2026-09-14T00:00:00.000Z');
    const source = branchRun('run-empty', BRANCH_A, 'WU', businessDate, '1234567890');
    source.rows = [];
    source.summary.systemTotal = 0;
    source.summary.journalTotal = 0;
    source.summary.matchedCount = 0;
    source.summary.totalCount = 0;
    repo.getBranchRunsForFinal.mockResolvedValue([source]);
    repo.listSystemTxByProvider.mockResolvedValue([]);

    const useCase = new CreateProviderFinalRunUseCase(repo as any);
    await useCase.execute('WU', ['run-empty'], admin);

    expect(repo.saveRun).toHaveBeenCalledWith(expect.objectContaining({
      stage: 'FINAL',
      postFinancial: true,
      sourceRunIds: ['run-empty'],
      result: expect.objectContaining({ totalCount: 0, matchedCount: 0, matchRate: 1 }),
    }));
  });

  it('posts matched debts even when Final still has discrepancies', async () => {
    const repo = makeRepo();
    const businessDate = new Date('2026-08-01T00:00:00.000Z');
    const source = branchRun('run-a', BRANCH_A, 'WU', businessDate, '1234567890', 100);
    source.rows.push({ code: '0987654321', amount: 50, currencyCode: 'USD', branchId: BRANCH_A });
    repo.getBranchRunsForFinal.mockResolvedValue([source]);
    repo.listSubmittedBranchRuns.mockResolvedValue([source.summary]);
    repo.listSystemTxByProvider.mockResolvedValue([
      { code: '1234567890', amount: 100, currencyCode: 'USD', branchId: BRANCH_A, transactionId: 'tx-1' },
    ]);

    const useCase = new CreateProviderFinalRunUseCase(repo as any);
    await useCase.execute('WU', ['run-a'], admin);
    expect(repo.saveRun).toHaveBeenCalledWith(expect.objectContaining({
      stage: 'FINAL', postFinancial: true, sourceRunIds: ['run-a'],
    }));
  });

  it('không chốt công nợ khi Final chỉ có Journal mà không có giao dịch hệ thống', async () => {
    const repo = makeRepo();
    const businessDate = new Date('2026-09-15T00:00:00.000Z');
    const source = branchRun('run-journal-only', BRANCH_A, 'WU', businessDate, '1234567890');
    repo.getBranchRunsForFinal.mockResolvedValue([source]);
    repo.listSystemTxByProvider.mockResolvedValue([]);

    await new CreateProviderFinalRunUseCase(repo as any).execute('WU', [source.summary.id], admin);

    expect(repo.saveRun).toHaveBeenCalledWith(expect.objectContaining({
      postFinancial: false,
      result: expect.objectContaining({
        matchedCount: 0,
        items: [expect.objectContaining({ status: 'MISSING_IN_SYSTEM' })],
      }),
    }));
  });

  it('không chốt công nợ khi Final chỉ có giao dịch hệ thống mà Journal rỗng', async () => {
    const repo = makeRepo();
    const businessDate = new Date('2026-09-15T00:00:00.000Z');
    const source = branchRun('run-system-only', BRANCH_A, 'WU', businessDate, '1234567890');
    source.rows = [];
    repo.getBranchRunsForFinal.mockResolvedValue([source]);
    repo.listSystemTxByProvider.mockResolvedValue([{
      code: '1234567890', amount: 100, currencyCode: 'USD', branchId: BRANCH_A, transactionId: 'tx-1',
    }]);

    await new CreateProviderFinalRunUseCase(repo as any).execute('WU', [source.summary.id], admin);

    expect(repo.saveRun).toHaveBeenCalledWith(expect.objectContaining({
      postFinancial: false,
      result: expect.objectContaining({
        matchedCount: 0,
        items: [expect.objectContaining({ status: 'MISSING_IN_JOURNAL', transactionId: 'tx-1' })],
      }),
    }));
  });

  it('ghi rõ sai Paid Currency và không chốt công nợ', async () => {
    const repo = makeRepo();
    const businessDate = new Date('2026-09-15T00:00:00.000Z');
    const source = branchRun('run-wrong-paid', BRANCH_A, 'WU', businessDate, '1234567890');
    source.summary.currencyCode = 'VND';
    source.rows = [{ code: '1234567890', amount: 2_600_000, currencyCode: 'VND', branchId: BRANCH_A }];
    repo.getBranchRunsForFinal.mockResolvedValue([source]);
    repo.listSystemTxByProvider.mockResolvedValue([{
      code: '1234567890', amount: 100, currencyCode: 'USD', branchId: BRANCH_A, transactionId: 'tx-1',
    }]);

    await new CreateProviderFinalRunUseCase(repo as any).execute('WU', [source.summary.id], admin);

    expect(repo.saveRun).toHaveBeenCalledWith(expect.objectContaining({
      postFinancial: false,
      result: expect.objectContaining({
        items: [expect.objectContaining({
          status: 'MISSING_IN_SYSTEM',
          note: 'Sai Paid Currency: Journal VND, giao dịch USD',
        })],
      }),
    }));
  });

  it('không chốt công nợ khi cùng Paid Currency nhưng sai số tiền', async () => {
    const repo = makeRepo();
    const businessDate = new Date('2026-09-15T00:00:00.000Z');
    const source = branchRun('run-wrong-amount', BRANCH_A, 'WU', businessDate, '1234567890', 99);
    repo.getBranchRunsForFinal.mockResolvedValue([source]);
    repo.listSystemTxByProvider.mockResolvedValue([{
      code: '1234567890', amount: 100, currencyCode: 'USD', branchId: BRANCH_A, transactionId: 'tx-1',
    }]);

    await new CreateProviderFinalRunUseCase(repo as any).execute('WU', [source.summary.id], admin);

    expect(repo.saveRun).toHaveBeenCalledWith(expect.objectContaining({
      postFinancial: false,
      result: expect.objectContaining({
        items: [expect.objectContaining({ status: 'AMOUNT_VARIANCE', varianceAmount: 1 })],
      }),
    }));
  });

  it.each([
    ['WU', '7996434323'],
    ['MG', 'AB12CD34'],
  ] as const)('Final %s ghép mã toàn công ty dù Journal và giao dịch thuộc hai chi nhánh khác nhau', async (provider, code) => {
    const repo = makeRepo();
    const businessDate = new Date('2026-09-10T00:00:00.000Z');
    const nctSource = branchRun('run-nct', BRANCH_A, provider, businessDate, code, 700);
    const lhpSource = branchRun('run-lhp', BRANCH_B, provider, businessDate, code, 700);
    lhpSource.rows = [];
    repo.getBranchRunsForFinal.mockResolvedValue([nctSource, lhpSource]);
    repo.listSubmittedBranchRuns.mockResolvedValue([nctSource.summary, lhpSource.summary]);
    repo.listSystemTxByProvider.mockResolvedValue([
      { code, amount: 700, currencyCode: 'USD', branchId: BRANCH_B, transactionId: 'tx-lhp' },
    ]);

    const useCase = new CreateProviderFinalRunUseCase(repo as any);
    await useCase.execute(provider, ['run-nct', 'run-lhp'], admin);

    expect(repo.saveRun).toHaveBeenCalledWith(expect.objectContaining({
      postFinancial: true,
      result: expect.objectContaining({
        matchedCount: 1,
        items: [expect.objectContaining({ transactionId: 'tx-lhp', branchId: BRANCH_B, status: 'MATCHED' })],
      }),
    }));
  });

  it('không yêu cầu chi nhánh khác có giao dịch hệ thống phải gửi bản trước', async () => {
    const repo = makeRepo();
    const businessDate = new Date('2026-08-01T00:00:00.000Z');
    const source = branchRun('run-a', BRANCH_A, 'WU', businessDate, '1234567890');
    repo.getBranchRunsForFinal.mockResolvedValue([source]);
    repo.listSubmittedBranchRuns.mockResolvedValue([source.summary]);
    repo.listSystemTxByProvider.mockResolvedValue([
      { code: '1234567890', amount: 100, currencyCode: 'USD', branchId: BRANCH_A, transactionId: 'tx-1' },
      { code: '0987654321', amount: 50, currencyCode: 'USD', branchId: BRANCH_B, transactionId: 'tx-2' },
    ]);

    const useCase = new CreateProviderFinalRunUseCase(repo as any);
    await useCase.execute('WU', ['run-a'], admin);
    expect(repo.saveRun).toHaveBeenCalledWith(expect.objectContaining({
      sourceRunIds: ['run-a'],
      result: expect.objectContaining({ totalCount: 2, matchedCount: 1 }),
    }));
  });

  it.each(['WU', 'MG'] as const)('không chốt Final %s nếu dữ liệu COMPLETED cùng mã bị trùng', async (provider) => {
    const repo = makeRepo();
    const businessDate = new Date('2026-09-10T00:00:00.000Z');
    const code = provider === 'WU' ? '1234567890' : 'AB12CD34';
    const runA = branchRun('run-a', BRANCH_A, provider, businessDate, code, 100);
    const runB = branchRun('run-b', BRANCH_B, provider, businessDate, code, 100);
    runB.rows = [];
    repo.getBranchRunsForFinal.mockResolvedValue([runA, runB]);
    repo.listSubmittedBranchRuns.mockResolvedValue([runA.summary, runB.summary]);
    repo.listSystemTxByProvider.mockResolvedValue([
      { code, amount: 100, currencyCode: 'USD', branchId: BRANCH_A, transactionId: 'tx-a' },
      { code, amount: 100, currencyCode: 'USD', branchId: BRANCH_B, transactionId: 'tx-b' },
    ]);

    const useCase = new CreateProviderFinalRunUseCase(repo as any);
    await expect(useCase.execute(provider, ['run-a', 'run-b'], admin)).rejects.toThrow(/COMPLETED bị trùng/);
    expect(repo.saveRun).not.toHaveBeenCalled();
  });
});

describe('ListReconciliationUseCase', () => {
  it('STAFF chỉ xem lịch sử/chi tiết của chi nhánh mình; GĐ lọc tùy ý', async () => {
    const repo = makeRepo();
    const useCase = new ListReconciliationUseCase(repo as any);

    await useCase.runs(staffA, undefined);
    expect(repo.listRuns).toHaveBeenLastCalledWith(BRANCH_A, undefined);
    await useCase.runs(admin, BRANCH_B);
    expect(repo.listRuns).toHaveBeenLastCalledWith(BRANCH_B, undefined);
    await useCase.runs(admin, undefined);
    expect(repo.listRuns).toHaveBeenLastCalledWith(undefined, undefined);

    repo.findRun.mockResolvedValue({ id: 'run-1', branchId: BRANCH_B });
    await expect(useCase.items(staffA, 'run-1')).rejects.toBeInstanceOf(ForbiddenException);
    await useCase.items(admin, 'run-1');
    expect(repo.getItems).toHaveBeenCalledWith('run-1');
  });
});
