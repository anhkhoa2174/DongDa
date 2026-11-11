import { useEffect, useMemo, useState } from 'react';
import {
  App,
  Alert,
  Button,
  Card,
  Col,
  DatePicker,
  Descriptions,
  Flex,
  Form,
  Input,
  InputNumber,
  List,
  Modal,
  Row,
  Segmented,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  theme,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  BankOutlined, CheckCircleOutlined, EyeOutlined, PayCircleOutlined, ReloadOutlined, SearchOutlined, WalletOutlined,
} from '@ant-design/icons';
import { PageScaffold } from '@/shared/components/PageScaffold';
import { DATE_INPUT_FORMAT, DATE_RANGE_PLACEHOLDERS } from '@/shared/utils/datePicker';
import { OperationalOverviewCard } from '@/shared/components/OperationalOverviewCard';
import { DailySummaryCard } from '@/shared/components/DailySummaryCard';
import { DailySummaryModal } from '@/shared/components/DailySummaryModal';
import { useAuthStore } from '@/modules/auth/model/auth.store';
import { hasPermission } from '@/modules/auth/model/permissions';
import {
  formatBankAccountLabel, formatCurrency, formatExchangeRate, numberInputFormatter, numberInputParser,
  usdInputFormatter, usdInputParser,
} from '@/shared/utils/formatters';
import { useActiveRates } from '@/modules/exchange-rate/hooks/useExchangeRates';
import { useBankAccounts } from '@/modules/bank-management/hooks/useBank';
import { useBranches } from '@/shared/hooks/useBranches';
import {
  useApprovePendingDebt, useDebtMovements, useDebts, useSettleDebtBatch,
} from '../hooks/useDebts';
import type { DebtAccountSummaryDto, DebtMovementDto, DebtStatus, ListDebtsParams } from '../api/debt.api';

const { RangePicker } = DatePicker;

const STATUS: Record<DebtStatus, { color: string; label: string }> = {
  PENDING: { color: 'gold', label: 'Chờ đối chiếu' },
  RECONCILED: { color: 'blue', label: 'Đã đối chiếu' },
  SETTLED: { color: 'green', label: 'Đã thanh toán' },
  CANCELLED: { color: 'default', label: 'Đã hủy' },
};

const toDateLabel = (value: string) => new Date(value).toLocaleDateString('vi-VN', { timeZone: 'UTC' });

const settlementPeriodLabel = (accounts: DebtAccountSummaryDto[]) => {
  const dates = accounts.map((account) => account.businessDate).sort();
  if (dates.length === 0) return '-';
  const from = toDateLabel(dates[0]);
  const to = toDateLabel(dates[dates.length - 1]);
  return from === to ? from : `${from} - ${to}`;
};

function getApiErrorMessage(error: unknown) {
  const response = (error as { response?: { data?: { message?: unknown } } })?.response;
  return typeof response?.data?.message === 'string' ? response.data.message : null;
}

interface SettlementForm {
  settlementSource?: 'CASH' | 'BANK';
  amount?: number;
  cashUsdAmount?: number;
  oddUsdAmount?: number;
  bankAccountId?: string;
  bankReference?: string;
  description?: string;
}

interface DebtSettlementGroup {
  key: string;
  businessDate: string;
  providerCode: string;
  currencyCode: 'USD' | 'VND';
  accounts: DebtAccountSummaryDto[];
  totalOutstanding: number;
}

const DEFAULT_SETTLEMENT_DESCRIPTION = 'Đã nhận thanh khoản từ Ngân hàng';

export function DebtSettlementPage() {
  const { message } = App.useApp();
  const { token } = theme.useToken();
  const role = useAuthStore((state) => state.user?.role);
  const canSettle = hasPermission(role, 'debt.settle');
  const [query, setQuery] = useState<ListDebtsParams>({});
  const [keyword, setKeyword] = useState('');
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [settlementCurrency, setSettlementCurrency] = useState<'USD' | 'VND' | null>(null);
  const [settleGroup, setSettleGroup] = useState<DebtSettlementGroup | null>(null);
  const [movementTarget, setMovementTarget] = useState<DebtAccountSummaryDto | null>(null);
  // Duyệt tay công nợ kẹt "Chờ đối chiếu" (giao dịch không khớp Journal) — bắt buộc lý do.
  const [approveTarget, setApproveTarget] = useState<DebtAccountSummaryDto | null>(null);
  const [approveForm] = Form.useForm<{ reason: string }>();
  const approvePending = useApprovePendingDebt();
  const [selectedDebtIds, setSelectedDebtIds] = useState<React.Key[]>([]);

  const submitApprove = async () => {
    if (!approveTarget) return;
    const { reason } = await approveForm.validateFields();
    try {
      await approvePending.mutateAsync({ id: approveTarget.id, reason: reason.trim() });
      message.success('Đã duyệt công nợ — chuyển sang Đã đối chiếu, có thể xử lý tiếp');
      setApproveTarget(null);
      approveForm.resetFields();
    } catch (error) {
      message.error(getApiErrorMessage(error) ?? 'Không duyệt được công nợ');
    }
  };
  const [settleForm] = Form.useForm<SettlementForm>();
  const [filterForm] = Form.useForm();

  const hasQuery = Object.values(query).some((value) => value !== undefined && value !== '');
  const { data: debts = [], isLoading, isError, refetch } = useDebts(hasQuery ? query : undefined);
  const { data: allDebts = [] } = useDebts();
  const { data: branches = [] } = useBranches();
  const { data: movements = [], isLoading: isLoadingMovements } = useDebtMovements(movementTarget?.id ?? null);
  const settleBatch = useSettleDebtBatch();
  const { data: bankAccounts = [] } = useBankAccounts();
  const { data: activeRates = [] } = useActiveRates();
  const settlementSource = Form.useWatch('settlementSource', settleForm) ?? 'CASH';
  const assignedSettlementBankIds = [...new Set(
    (settleGroup?.accounts ?? []).map((account) => account.settlementBankAccountId).filter((id): id is string => Boolean(id)),
  )];
  const canSettleWuByBank = settleGroup?.providerCode !== 'WU'
    || (assignedSettlementBankIds.length === 1
      && settleGroup.accounts.every((account) => Boolean(account.settlementBankAccountId)));
  const bankRate = activeRates.find((rate) => (
    rate.rateType === 'BANK_RATE' && rate.fromCurrency === 'USD' && rate.toCurrency === 'VND'
  ));
  const matchingBankAccounts = bankAccounts.filter((account) => (
    canSettleWuByBank
    &&
    account.currencyCode === settlementCurrency
    && (assignedSettlementBankIds.length === 0 || assignedSettlementBankIds.includes(account.id))
  ));

  const branchById = useMemo(
    () => new Map(branches.map((branch) => [branch.id, branch.name])),
    [branches],
  );
  const visibleDebts = useMemo(() => {
    const normalizedKeyword = keyword.trim().toLocaleLowerCase('vi');
    return debts.filter((debt) => {
      const searchableText = [
        debt.providerCode,
        debt.currencyCode,
        debt.name,
        branchById.get(debt.branchId),
      ].filter(Boolean).join(' ').toLocaleLowerCase('vi');
      return !normalizedKeyword || searchableText.includes(normalizedKeyword);
    });
  }, [branchById, debts, keyword]);
  const dailyGroups = useMemo(() => {
    const groups = new Map<string, DebtAccountSummaryDto[]>();
    for (const debt of visibleDebts) {
      const day = debt.businessDate.slice(0, 10);
      const accounts = groups.get(day) ?? [];
      accounts.push(debt);
      groups.set(day, accounts);
    }
    return [...groups.entries()]
      .sort(([first], [second]) => second.localeCompare(first))
      .map(([day, accounts]) => ({
        day,
        accounts,
        branchCount: new Set(accounts.map((account) => account.branchId)).size,
        pending: accounts.filter((account) => account.status === 'PENDING').length,
        reconciled: accounts.filter((account) => account.status === 'RECONCILED').length,
        settled: accounts.filter((account) => account.status === 'SETTLED').length,
        cancelled: accounts.filter((account) => account.status === 'CANCELLED').length,
        currencies: ['USD', 'VND'].map((currency) => ({
          currency,
          total: accounts.filter((account) => account.currencyCode === currency)
            .reduce((sum, account) => sum + account.totalDebt, 0),
          outstanding: accounts.filter((account) => account.currencyCode === currency)
            .reduce((sum, account) => sum + account.outstanding, 0),
        })),
      }));
  }, [visibleDebts]);
  const selectedDayDebts = dailyGroups.find((group) => group.day === selectedDay)?.accounts ?? [];
  const totals = useMemo(() => ({
    pending: allDebts.filter((debt) => debt.status === 'PENDING').length,
    reconciled: allDebts.filter((debt) => debt.status === 'RECONCILED').length,
    settled: allDebts.filter((debt) => debt.status === 'SETTLED').length,
    outstandingVnd: allDebts
      .filter((debt) => debt.currencyCode === 'VND')
      .reduce((sum, debt) => sum + debt.outstanding, 0),
    outstandingUsd: allDebts
      .filter((debt) => debt.currencyCode === 'USD')
      .reduce((sum, debt) => sum + debt.outstanding, 0),
  }), [allDebts]);

  const resetFilters = () => {
    filterForm.resetFields();
    setQuery({});
    setKeyword('');
  };

  useEffect(() => {
    setSelectedDebtIds([]);
  }, [keyword, query, selectedDay]);

  const openSettlement = (group: DebtSettlementGroup) => {
    const bankIds = [...new Set(group.accounts.map((account) => account.settlementBankAccountId).filter((id): id is string => Boolean(id)))];
    const canUseBank = group.providerCode !== 'WU'
      || (bankIds.length === 1 && group.accounts.every((account) => Boolean(account.settlementBankAccountId)));
    setSettlementCurrency(group.currencyCode);
    setSettleGroup(group);
    settleForm.resetFields();
    settleForm.setFieldsValue({
      settlementSource: canUseBank ? 'BANK' : 'CASH',
      bankAccountId: canUseBank && bankIds.length === 1 ? bankIds[0] : undefined,
      amount: group.totalOutstanding,
      description: DEFAULT_SETTLEMENT_DESCRIPTION,
    });
  };

  const closeSettlement = () => {
    settleForm.resetFields();
    setSettleGroup(null);
    setSettlementCurrency(null);
  };

  const openSelectedSettlement = () => {
    const accounts = selectedDayDebts.filter((debt) => (
      selectedDebtIds.includes(debt.id) && debt.status === 'RECONCILED' && debt.outstanding > 0
    ));
    if (accounts.length === 0) {
      message.warning('Chọn ít nhất một công nợ đã đối chiếu');
      return;
    }
    const first = accounts[0];
    const sameGroup = accounts.every((debt) => (
      debt.providerCode === first.providerCode && debt.currencyCode === first.currencyCode
    ));
    if (!sameGroup) {
      message.warning('Chỉ chọn các công nợ cùng đối tác và loại tiền');
      return;
    }
    openSettlement({
      key: `selected:${first.businessDate}:${first.providerCode}:${first.currencyCode}`,
      businessDate: first.businessDate,
      providerCode: first.providerCode,
      currencyCode: first.currencyCode as 'USD' | 'VND',
      accounts,
      totalOutstanding: Number(accounts.reduce((sum, debt) => sum + debt.outstanding, 0).toFixed(2)),
    });
  };

  const submitSettlement = async (values: SettlementForm) => {
    if (!settleGroup) return;
    try {
      await settleBatch.mutateAsync({
        debtAccountIds: settleGroup.accounts.map((account) => account.id),
        amount: settleGroup.totalOutstanding,
        settlementSource: values.settlementSource ?? 'BANK',
        bankAccountId: values.bankAccountId,
        bankReference: values.bankReference,
        description: values.description?.trim() || DEFAULT_SETTLEMENT_DESCRIPTION,
      });
      message.success(`Đã tất toán tổng ${settleGroup.accounts.length} khoản công nợ chi nhánh`);
      setSelectedDebtIds([]);
      closeSettlement();
    } catch (error: unknown) {
      message.error(getApiErrorMessage(error) ?? 'Không thể xử lý công nợ');
    }
  };

  const columns: ColumnsType<DebtAccountSummaryDto> = [
    {
      title: 'Đối tác',
      dataIndex: 'providerCode',
      width: 90,
      render: (value: string) => <Tag color={value === 'WU' ? 'blue' : 'cyan'}>{value}</Tag>,
    },
    {
      title: 'Chi nhánh',
      dataIndex: 'branchId',
      width: 190,
      render: (value: string) => branchById.get(value) ?? value,
    },
    { title: 'Loại tiền', dataIndex: 'currencyCode', width: 95, align: 'center' },
    {
      title: 'Phát sinh',
      dataIndex: 'totalDebt',
      align: 'right',
      width: 165,
      render: (value: number, record) => formatCurrency(value, record.currencyCode),
    },
    {
      title: 'Còn lại',
      dataIndex: 'outstanding',
      align: 'right',
      width: 165,
      render: (value: number, record) => (
        <Typography.Text strong type={value > 0 ? 'danger' : undefined}>
          {formatCurrency(value, record.currencyCode)}
        </Typography.Text>
      ),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      width: 155,
      render: (value: DebtStatus) => <Tag color={STATUS[value].color}>{STATUS[value].label}</Tag>,
    },
    {
      title: 'Ngân hàng',
      dataIndex: 'settlementBankAccountId',
      width: 170,
      render: (value?: string | null) => {
        const account = bankAccounts.find((item) => item.id === value);
        return account ? formatBankAccountLabel(account) : '-';
      },
    },
    {
      title: 'Thao tác',
      key: 'actions',
      fixed: 'right',
      width: 205,
      render: (_, record) => (
        <Space size={6}>
          <Button size="small" icon={<EyeOutlined />} onClick={() => setMovementTarget(record)}>
            Lịch sử
          </Button>
          {canSettle && record.status === 'PENDING' && (
            <Button size="small" icon={<CheckCircleOutlined />} onClick={() => setApproveTarget(record)}>
              Duyệt
            </Button>
          )}
          {canSettle && record.status === 'RECONCILED' && record.outstanding > 0 && (
            <Button
              type="primary"
              size="small"
              icon={<PayCircleOutlined />}
              onClick={() => {
                openSettlement({
                  key: record.id,
                  businessDate: record.businessDate,
                  providerCode: record.providerCode,
                  currencyCode: record.currencyCode as 'USD' | 'VND',
                  accounts: [record],
                  totalOutstanding: record.outstanding,
                });
              }}
            >
              Xử lý tổng
            </Button>
          )}
        </Space>
      ),
    },
  ];

  return (
    <PageScaffold
      title="Công Nợ"
      description="Theo dõi và giải quyết công nợ WU/MG theo ngày, chi nhánh và loại tiền trên một màn hình."
      moduleName="debt-management"
    >
      <Space direction="vertical" size={16} className="w-full">
        <OperationalOverviewCard
          eyebrow="Tổng quan hiện tại"
          title="Công nợ WU/MG toàn hệ thống"
          icon={<PayCircleOutlined />}
          metrics={[
            { label: 'Còn nợ VND', value: formatCurrency(totals.outstandingVnd, 'VND') },
            { label: 'Còn nợ USD', value: formatCurrency(totals.outstandingUsd, 'USD') },
            { label: 'Chờ đối chiếu', value: `${totals.pending} khoản` },
            { label: 'Chờ thanh toán', value: `${totals.reconciled} khoản`, note: `${totals.settled} khoản đã thanh toán` },
          ]}
        />

        <Card
          title="Công nợ theo ngày"
          extra={<Tag>{dailyGroups.length} ngày · {visibleDebts.length} khoản</Tag>}
          style={{ background: token.colorFillAlter, borderColor: token.colorBorderSecondary, borderRadius: token.borderRadiusLG, boxShadow: token.boxShadowTertiary }}
          styles={{ body: { padding: token.padding } }}
        >
          <Form form={filterForm} initialValues={{ status: 'ALL' }} className="mb-4">
            <Row gutter={[8, 8]}>
              <Col xs={24} md={12} xl={5}>
                <Form.Item name="dateRange" noStyle>
                  <RangePicker
                    className="w-full"
                    format={DATE_INPUT_FORMAT}
                    placeholder={DATE_RANGE_PLACEHOLDERS}
                    onChange={(dates) => setQuery((current) => ({
                      ...current,
                      dateFrom: dates?.[0]?.format('YYYY-MM-DD'),
                      dateTo: dates?.[1]?.format('YYYY-MM-DD'),
                    }))}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={12} xl={4}>
                <Form.Item name="bankAccountId" noStyle>
                  <Select
                    className="w-full"
                    allowClear
                    showSearch
                    optionFilterProp="label"
                    placeholder="Tất cả ngân hàng"
                    options={bankAccounts.map((account) => ({
                      value: account.id,
                      label: formatBankAccountLabel(account),
                    }))}
                    onChange={(bankAccountId) => setQuery((current) => ({ ...current, bankAccountId }))}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={12} xl={4}>
                <Form.Item name="branchId" noStyle>
                  <Select
                    className="w-full"
                    allowClear
                    showSearch
                    optionFilterProp="label"
                    placeholder="Tất cả chi nhánh"
                    options={branches.map((branch) => ({ value: branch.id, label: `${branch.code} - ${branch.name}` }))}
                    onChange={(branchId) => setQuery((current) => ({ ...current, branchId }))}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={12} xl={3}>
                <Form.Item name="keyword" noStyle>
                  <Input
                    allowClear
                    prefix={<SearchOutlined className="text-slate-400" />}
                    placeholder="Tìm công nợ..."
                    onChange={(event) => setKeyword(event.target.value)}
                  />
                </Form.Item>
              </Col>
              <Col xs={12} md={6} xl={2}>
                <Form.Item name="providerCode" noStyle>
                  <Select
                    className="w-full"
                    allowClear
                    placeholder="WU / MG"
                    options={['WU', 'MG'].map((value) => ({ value, label: value }))}
                    onChange={(providerCode) => setQuery((current) => ({ ...current, providerCode }))}
                  />
                </Form.Item>
              </Col>
              <Col xs={12} md={6} xl={2}>
                <Form.Item name="currencyCode" noStyle>
                  <Select
                    className="w-full"
                    allowClear
                    placeholder="USD / VND"
                    options={['USD', 'VND'].map((value) => ({ value, label: value }))}
                    onChange={(currencyCode) => setQuery((current) => ({ ...current, currencyCode }))}
                  />
                </Form.Item>
              </Col>
              <Col xs={12} md={6} xl={2}>
                <Form.Item name="status" noStyle>
                  <Select
                    className="w-full"
                    options={[
                      { value: 'ALL', label: 'Tất cả trạng thái' },
                      ...Object.entries(STATUS).map(([value, meta]) => ({ value, label: meta.label })),
                    ]}
                    onChange={(value: DebtStatus | 'ALL') => setQuery((current) => ({
                      ...current,
                      status: value === 'ALL' ? undefined : value,
                    }))}
                  />
                </Form.Item>
              </Col>
              <Col xs={12} md={6} xl={2}>
                <Form.Item noStyle>
                  <Button className="w-full" icon={<ReloadOutlined />} onClick={resetFilters}>Xóa bộ lọc</Button>
                </Form.Item>
              </Col>
            </Row>
          </Form>

          {isError ? (
            <Alert type="error" showIcon message="Không tải được danh sách công nợ" action={<Button onClick={() => void refetch()}>Thử lại</Button>} />
          ) : (
            <List
              loading={isLoading}
              split={false}
              dataSource={dailyGroups}
              locale={{ emptyText: 'Không có công nợ trong phạm vi đã chọn' }}
              pagination={{ pageSize: 12, hideOnSinglePage: true, showTotal: (total) => `${total} ngày công nợ` }}
              renderItem={(group) => (
                <List.Item key={group.day} style={{ display: 'block', padding: `${token.paddingXS}px 0` }}>
                  <DailySummaryCard
                    date={toDateLabel(group.day)}
                    count={group.accounts.length}
                    metrics={[
                      { label: 'Chi nhánh', value: group.branchCount },
                      ...group.currencies.map(({ currency, total, outstanding }) => ({
                        label: `Phát sinh ${currency}`,
                        value: <Flex vertical gap={token.marginXXS}>
                          <span>{formatCurrency(total, currency)}</span>
                          <Typography.Text type={outstanding > 0 ? 'danger' : 'secondary'} style={{ fontSize: token.fontSizeSM }}>Còn lại {formatCurrency(outstanding, currency)}</Typography.Text>
                        </Flex>,
                      })),
                    ]}
                    status={<>
                        {group.pending > 0 && <Tag color="gold">Chờ đối chiếu {group.pending}</Tag>}
                        {group.reconciled > 0 && <Tag color="blue">Đã đối chiếu {group.reconciled}</Tag>}
                        {group.settled > 0 && <Tag color="green">Đã thanh toán {group.settled}</Tag>}
                        {group.cancelled > 0 && <Tag>Đã hủy {group.cancelled}</Tag>}
                    </>}
                    onClick={() => setSelectedDay(group.day)}
                  />
                </List.Item>
              )}
            />
          )}
        </Card>
      </Space>

      <DailySummaryModal<DebtAccountSummaryDto>
        key={selectedDay ?? 'closed'}
        open={selectedDay !== null}
        title={selectedDay ? `Công nợ ngày ${toDateLabel(selectedDay)}` : 'Công nợ'}
        onClose={() => setSelectedDay(null)}
        onSearchChange={() => setSelectedDebtIds([])}
        getSearchText={(record) => [record.name, record.providerCode, record.currencyCode, branchById.get(record.branchId)].join(' ')}
        extra={canSettle && <Button type="primary" icon={<PayCircleOutlined />} disabled={selectedDebtIds.length === 0} onClick={openSelectedSettlement}>Thanh toán đã chọn ({selectedDebtIds.length})</Button>}
        tableProps={{
          rowKey: 'id', loading: isLoading, dataSource: selectedDayDebts,
          columns: columns.map((column) => {
            if (!('dataIndex' in column)) return column;
            const options = column.dataIndex === 'status'
              ? Object.entries(STATUS).map(([value, meta]) => ({ value, text: meta.label }))
              : column.dataIndex === 'providerCode' ? ['WU', 'MG'].map((value) => ({ value, text: value }))
                : column.dataIndex === 'currencyCode' ? ['USD', 'VND'].map((value) => ({ value, text: value }))
                  : column.dataIndex === 'branchId' ? branches.map((branch) => ({ value: branch.id, text: branch.name }))
                    : undefined;
            if (!options) return column;
            const field = column.dataIndex as keyof DebtAccountSummaryDto;
            return { ...column, filters: options, onFilter: (value: React.Key | boolean, record: DebtAccountSummaryDto) => record[field] === value };
          }),
          rowSelection: canSettle ? {
            selectedRowKeys: selectedDebtIds, onChange: setSelectedDebtIds,
            getCheckboxProps: (record) => ({ disabled: record.status !== 'RECONCILED' || record.outstanding <= 0 }),
          } : undefined,
          onChange: (_pagination, _filters, _sorter, extra) => { if (extra.action === 'filter') setSelectedDebtIds([]); },
          expandable: { expandedRowRender: (record) => <Descriptions size="small" column={{ xs: 1, sm: 2 }} items={[
            { key: 'name', label: 'Công nợ', children: record.name },
            { key: 'transaction', label: 'Mã giao dịch', children: record.transactionId ?? '-' },
          ]} /> },
        }}
      />

      <Modal
        zIndex={1100}
        title={`Giải quyết công nợ ${settlementCurrency ?? ''}`}
        open={!!settlementCurrency}
        onCancel={closeSettlement}
        onOk={() => settleForm.submit()}
        confirmLoading={settleBatch.isPending}
        okText="Xác nhận xử lý"
        okButtonProps={{
          disabled: !settleGroup
            || (settlementSource === 'CASH' && settlementCurrency === 'USD' && !bankRate)
            || (settlementSource === 'BANK' && matchingBankAccounts.length === 0),
        }}
        destroyOnHidden
      >
        {settleGroup && (
          <>
            <Card size="small" className="mb-4">
              <Row gutter={[12, 8]}>
                <Col span={12}><Typography.Text type="secondary">Kỳ công nợ</Typography.Text><div className="font-semibold">{settlementPeriodLabel(settleGroup.accounts)}</div></Col>
                <Col span={12}><Typography.Text type="secondary">Đối tác</Typography.Text><div className="font-semibold">{settleGroup.providerCode}</div></Col>
                <Col span={12}><Typography.Text type="secondary">Số giao dịch</Typography.Text><div className="font-semibold">{settleGroup.accounts.length} khoản</div></Col>
                <Col span={12}><Typography.Text type="secondary">Tổng chính xác</Typography.Text><div className="font-semibold text-red-600">{formatCurrency(settleGroup.totalOutstanding, settleGroup.currencyCode)}</div></Col>
              </Row>
            </Card>
            <Form form={settleForm} layout="vertical" onFinish={submitSettlement}>
              <Form.Item name="settlementSource" label="Nguồn tiền nhận" rules={[{ required: true }]}>
                <Segmented
                  block
                  options={[
                    { value: 'CASH', label: 'Tiền mặt (Quỹ)', icon: <WalletOutlined /> },
                    { value: 'BANK', label: 'Ngân hàng', icon: <BankOutlined /> },
                  ]}
                />
              </Form.Item>

              {settlementSource === 'BANK' ? (
                <>
                  <Alert
                    className="mb-4"
                    type={matchingBankAccounts.length > 0 ? 'info' : 'warning'}
                    showIcon
                    message={matchingBankAccounts.length > 0
                      ? `Tiền ${settleGroup.currencyCode} nhận vào một lần và phân bổ tất toán ${settleGroup.accounts.length} chi nhánh.`
                      : !canSettleWuByBank
                        ? 'Các công nợ WU không cùng tài khoản ngân hàng đã gắn. Hãy chọn nguồn Tiền mặt hoặc thanh toán riêng theo từng ngân hàng.'
                        : `Chưa có tài khoản ngân hàng ${settleGroup.currencyCode} đang hoạt động. Có thể chuyển sang nguồn Tiền mặt (Quỹ).`}
                  />
                  <Form.Item name="bankAccountId" label="Tài khoản ngân hàng nhận" rules={[{ required: true, message: 'Chọn tài khoản ngân hàng' }]}>
                    <Select
                      showSearch
                      optionFilterProp="label"
                      placeholder={`Chọn tài khoản ${settleGroup.currencyCode}`}
                      options={matchingBankAccounts.map((account) => ({
                        value: account.id,
                        label: formatBankAccountLabel(account),
                      }))}
                    />
                  </Form.Item>
                  <Form.Item name="amount" label="Tổng tiền nhận đã đối chiếu">
                    <InputNumber
                      className="w-full"
                      value={settleGroup.totalOutstanding}
                      precision={settleGroup.currencyCode === 'VND' ? 0 : 2}
                      controls={false}
                      readOnly
                      formatter={numberInputFormatter}
                      parser={numberInputParser}
                      addonAfter={settleGroup.currencyCode}
                    />
                  </Form.Item>
                  <Form.Item name="bankReference" label="Mã tham chiếu ngân hàng (không bắt buộc)">
                    <Input prefix={<BankOutlined />} maxLength={100} placeholder="Nhập khi có mã trên sao kê" />
                  </Form.Item>
                </>
              ) : settleGroup.currencyCode === 'USD' ? (
                <>
                  <Alert
                    className="mb-4"
                    type={bankRate ? 'info' : 'warning'}
                    showIcon
                    message={bankRate
                      ? `Tỷ giá ngân hàng active: ${formatExchangeRate(bankRate.rate)} VND/USD`
                      : 'Chưa có tỷ giá ngân hàng USD/VND active'}
                    description="Phần nguyên nhận bằng USD tiền mặt; phần lẻ dưới 1 USD được quy đổi và nhận bằng VND."
                  />
                  <Row gutter={12}>
                    <Col span={12}><Form.Item label="Phần nguyên USD"><InputNumber className="w-full" value={Math.trunc(settleGroup.totalOutstanding)} precision={0} readOnly controls={false} formatter={usdInputFormatter} parser={usdInputParser} addonAfter="USD" /></Form.Item></Col>
                    <Col span={12}><Form.Item label="Phần lẻ USD"><InputNumber className="w-full" value={Number((settleGroup.totalOutstanding - Math.trunc(settleGroup.totalOutstanding)).toFixed(2))} precision={2} readOnly controls={false} formatter={usdInputFormatter} parser={usdInputParser} addonAfter="USD" /></Form.Item></Col>
                    <Col span={24}><Form.Item label="VND nhận cho phần lẻ"><InputNumber className="w-full" value={Math.round(Number((settleGroup.totalOutstanding - Math.trunc(settleGroup.totalOutstanding)).toFixed(2)) * (bankRate?.rate ?? 0))} readOnly controls={false} formatter={numberInputFormatter} parser={numberInputParser} addonAfter="VND" /></Form.Item></Col>
                  </Row>
                </>
              ) : (
                <>
                  <Alert
                    className="mb-4"
                    type="info"
                    showIcon
                    message="Tiền VND được ghi tăng vào quỹ tiền mặt Hội sở và đồng thời giảm công nợ."
                  />
                  <Form.Item name="amount" label="Tổng tiền nhận đã đối chiếu">
                    <InputNumber className="w-full" value={settleGroup.totalOutstanding} precision={0} readOnly controls={false} formatter={numberInputFormatter} parser={numberInputParser} addonAfter="VND" />
                  </Form.Item>
                </>
              )}
              <Form.Item name="description" label="Diễn giải" rules={[{ required: true, message: 'Nhập diễn giải xử lý' }]}>
                <Input.TextArea rows={3} maxLength={500} showCount placeholder="Chỉ sửa khi có diễn giải khác" />
              </Form.Item>
            </Form>
          </>
        )}
      </Modal>

      <Modal
        title={`Duyệt công nợ - ${approveTarget?.name ?? ''}`}
        zIndex={1100}
        open={!!approveTarget}
        okText="Duyệt"
        cancelText="Hủy"
        confirmLoading={approvePending.isPending}
        onOk={submitApprove}
        onCancel={() => {
          setApproveTarget(null);
          approveForm.resetFields();
        }}
        destroyOnClose
      >
        <Alert
          type="warning"
          showIcon
          className="mb-4"
          message="Công nợ này chưa khớp đối chiếu tự động"
          description="Duyệt tay sẽ chuyển công nợ sang Đã đối chiếu để xử lý/thanh toán như bình thường. Thao tác được ghi nhật ký kèm lý do và không hoàn tác được."
        />
        {approveTarget && (
          <Typography.Paragraph>
            Số tiền: <Typography.Text strong>{formatCurrency(approveTarget.outstanding, approveTarget.currencyCode)}</Typography.Text>
            {' · '}Ngày: {toDateLabel(approveTarget.businessDate)}
          </Typography.Paragraph>
        )}
        <Form form={approveForm} layout="vertical" preserve={false}>
          <Form.Item
            name="reason"
            label="Lý do duyệt"
            rules={[{ required: true, whitespace: true, message: 'Vui lòng nhập lý do duyệt' }]}
          >
            <Input.TextArea rows={3} maxLength={500} showCount placeholder="VD: Journal WU thiếu dòng, đã xác nhận trực tiếp với WU" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={`Lịch sử biến động - ${movementTarget?.name ?? ''}`}
        zIndex={1100}
        open={!!movementTarget}
        onCancel={() => setMovementTarget(null)}
        footer={null}
        width={760}
      >
        <Table
          rowKey="id"
          size="small"
          loading={isLoadingMovements}
          pagination={{ pageSize: 8 }}
          dataSource={movements}
          columns={[
            { title: 'Loại', dataIndex: 'movementType', render: (value) => <Tag color={value === 'SETTLEMENT' ? 'green' : 'gold'}>{value === 'SETTLEMENT' ? 'Xử lý' : 'Phát sinh'}</Tag> },
            { title: 'Số tiền', dataIndex: 'amount', align: 'right', render: (value: number, record: DebtMovementDto) => formatCurrency(value, record.currencyCode) },
            { title: 'Ngày ghi nhận', dataIndex: 'businessDate', render: toDateLabel },
            { title: 'Diễn giải', dataIndex: 'description', ellipsis: true },
          ]}
        />
      </Modal>
    </PageScaffold>
  );
}
