// Báo cáo lợi nhuận — theo chi nhánh, loại GD, ngày, từng giao dịch + cảnh báo GD lỗ (/reports/profit)
import { FileExcelOutlined, WarningOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Col, DatePicker, Row, Segmented, Select, Space, Statistic, Switch, Table, Tabs, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useMutation } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import dayjs, { type Dayjs } from 'dayjs';
import { PageScaffold } from '@/shared/components/PageScaffold';
import { useBranches } from '@/shared/hooks/useBranches';
import { useNotify } from '@/app/providers/notifications/useNotify';
import { getApiErrorMessage } from '@/shared/utils/errors';
import { formatNumber, formatVnd } from '@/shared/utils/formatters';
import { DATE_INPUT_FORMAT, DATE_RANGE_PLACEHOLDERS } from '@/shared/utils/datePicker';
import { profitApi, type ProfitReportDto, type ProfitRow, type ProfitStatus, type ProfitTxType } from '../api/profit.api';
import { useProfitReport } from '../hooks/useProfitReport';

type PeriodMode = 'day' | 'month' | 'range';

const POSITIVE = '#16a34a';
const NEGATIVE = '#dc2626';
const TYPE_ORDER: ProfitTxType[] = ['WU', 'MG', 'FX_BUY', 'FX_SELL', 'DOMESTIC_TRANSFER', 'FUND_FX_BUY'];
const TYPE_LABELS: Record<ProfitTxType, string> = {
  WU: 'Western Union',
  MG: 'MoneyGram',
  FX_BUY: 'Mua ngoại tệ',
  FX_SELL: 'Bán ngoại tệ',
  DOMESTIC_TRANSFER: 'Chuyển tiền',
  FUND_FX_BUY: 'Quỹ Chung mua NT',
};
const TYPE_COLORS: Record<ProfitTxType, string> = {
  WU: 'gold', MG: 'purple', FX_BUY: 'cyan', FX_SELL: 'blue', DOMESTIC_TRANSFER: 'geekblue', FUND_FX_BUY: 'magenta',
};
const STATUS_TAGS: Record<ProfitStatus, { label: string; color: string }> = {
  DONE: { label: 'Đã chốt', color: 'green' },
  PARTIAL: { label: 'Đổi một phần', color: 'orange' },
  PENDING: { label: 'Chờ đổi · tạm tính', color: 'gold' },
  CONVERSION: { label: 'Lần đổi ra VND', color: 'default' },
};

function ProfitValue({ value, strong }: { value: number | null; strong?: boolean }) {
  if (value == null) return <Typography.Text type="secondary">Chưa tạm tính được</Typography.Text>;
  return (
    <Typography.Text strong={strong} style={{ color: value < 0 ? NEGATIVE : value > 0 ? POSITIVE : undefined }}>
      {formatVnd(value)}
    </Typography.Text>
  );
}

function periodRange(mode: PeriodMode, day: Dayjs, month: Dayjs, range: [Dayjs, Dayjs]): [string, string] {
  if (mode === 'day') return [day.format('YYYY-MM-DD'), day.format('YYYY-MM-DD')];
  if (mode === 'month') return [month.startOf('month').format('YYYY-MM-DD'), month.endOf('month').format('YYYY-MM-DD')];
  return [range[0].format('YYYY-MM-DD'), range[1].format('YYYY-MM-DD')];
}

export function ProfitReportPage() {
  const notify = useNotify();
  const { data: branches = [] } = useBranches();
  const [branchIds, setBranchIds] = useState<string[]>([]);
  const [mode, setMode] = useState<PeriodMode>('month');
  const [day, setDay] = useState<Dayjs>(dayjs());
  const [month, setMonth] = useState<Dayjs>(dayjs());
  const [range, setRange] = useState<[Dayjs, Dayjs]>([dayjs().subtract(6, 'day'), dayjs()]);
  const [typeFilter, setTypeFilter] = useState<ProfitTxType | 'ALL'>('ALL');
  const [lossOnly, setLossOnly] = useState(false);
  const [tab, setTab] = useState('branch');

  const [dateFrom, dateTo] = periodRange(mode, day, month, range);
  const params = useMemo(() => ({ branchIds, dateFrom, dateTo }), [branchIds, dateFrom, dateTo]);
  const { data, isFetching, error } = useProfitReport(params);

  const exportExcel = useMutation({
    mutationFn: () => profitApi.exportExcel(params),
    onSuccess: () => notify.success('Đã tải file Excel báo cáo lợi nhuận'),
    onError: (err: unknown) => notify.error(getApiErrorMessage(err, 'Không thể xuất báo cáo')),
  });

  const rows = useMemo(() => (data?.rows ?? []).filter((row) => (
    (typeFilter === 'ALL' || row.type === typeFilter)
    && (!lossOnly || (row.profitVnd != null && row.profitVnd < 0))
  )), [data, typeFilter, lossOnly]);

  const totals = data?.totals;
  const periodLabel = dateFrom === dateTo
    ? dayjs(dateFrom).format('DD/MM/YYYY')
    : `${dayjs(dateFrom).format('DD/MM/YYYY')} – ${dayjs(dateTo).format('DD/MM/YYYY')}`;

  return (
    <PageScaffold
      title="Báo cáo lợi nhuận"
      description="Lợi nhuận theo chi nhánh, loại giao dịch, từng ngày và từng giao dịch — cảnh báo giao dịch lỗ."
      moduleName="reports"
    >
      <Card className="mb-4">
        <Row gutter={[16, 12]} align="bottom">
          <Col xs={24} md={9}>
            <Typography.Text type="secondary" className="text-xs!">Chi nhánh (chọn 1 hoặc nhiều để so sánh)</Typography.Text>
            <Select
              mode="multiple"
              allowClear
              className="w-full"
              placeholder="Toàn hệ thống"
              value={branchIds}
              onChange={setBranchIds}
              maxTagCount="responsive"
              optionFilterProp="label"
              options={branches.map((b) => ({ value: b.id, label: `${b.code} - ${b.name}` }))}
            />
          </Col>
          <Col xs={24} md={5}>
            <Typography.Text type="secondary" className="text-xs!">Xem theo</Typography.Text>
            <Segmented
              block
              value={mode}
              onChange={(value) => setMode(value as PeriodMode)}
              options={[{ value: 'day', label: 'Ngày' }, { value: 'month', label: 'Tháng' }, { value: 'range', label: 'Khoảng' }]}
            />
          </Col>
          <Col xs={24} md={6}>
            <Typography.Text type="secondary" className="text-xs!">Kỳ báo cáo</Typography.Text>
            {mode === 'day' && (
              <DatePicker className="w-full" format={DATE_INPUT_FORMAT} allowClear={false} value={day} onChange={(v) => v && setDay(v)} />
            )}
            {mode === 'month' && (
              <DatePicker picker="month" className="w-full" format="MM/YYYY" allowClear={false} value={month} onChange={(v) => v && setMonth(v)} />
            )}
            {mode === 'range' && (
              <DatePicker.RangePicker
                className="w-full"
                format={DATE_INPUT_FORMAT}
                placeholder={DATE_RANGE_PLACEHOLDERS}
                allowClear={false}
                value={range}
                onChange={(v) => v?.[0] && v[1] && setRange([v[0], v[1]])}
              />
            )}
          </Col>
          <Col xs={24} md={4}>
            <Button block icon={<FileExcelOutlined />} loading={exportExcel.isPending} onClick={() => exportExcel.mutate()}>
              Xuất Excel
            </Button>
          </Col>
        </Row>
      </Card>

      {error && <Alert type="error" showIcon className="mb-4" message={getApiErrorMessage(error, 'Không tải được báo cáo lợi nhuận')} />}

      {totals && totals.lossCount > 0 && (
        <Alert
          type="error"
          showIcon
          icon={<WarningOutlined />}
          className="mb-4"
          message={`Có ${totals.lossCount} giao dịch lỗ trong kỳ ${periodLabel} — tổng lỗ ${formatVnd(totals.lossVnd)}`}
          action={<Button size="small" danger onClick={() => setTab('losses')}>Xem giao dịch lỗ</Button>}
        />
      )}

      <Row gutter={[16, 16]} className="mb-4">
        <Col xs={12} md={6}>
          <Card loading={isFetching && !data}>
            <Statistic
              title={`Tổng lợi nhuận · ${periodLabel}`}
              value={totals?.profitVnd ?? 0}
              formatter={(v) => formatVnd(Number(v))}
              valueStyle={{ color: (totals?.profitVnd ?? 0) < 0 ? NEGATIVE : POSITIVE }}
            />
            {!!totals?.estimatedVnd && (
              <Typography.Text type="secondary" className="text-xs!">
                trong đó tạm tính {formatVnd(totals.estimatedVnd)} ({totals.pendingCount} GD ngoại tệ chưa đổi)
              </Typography.Text>
            )}
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card loading={isFetching && !data}>
            <Statistic title="Số giao dịch" value={totals?.count ?? 0} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card loading={isFetching && !data}>
            <Statistic title="Giao dịch lỗ" value={totals?.lossCount ?? 0} valueStyle={{ color: totals?.lossCount ? NEGATIVE : undefined }} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card loading={isFetching && !data}>
            <Statistic title="Tổng lỗ" value={totals?.lossVnd ?? 0} formatter={(v) => formatVnd(Number(v))} valueStyle={{ color: totals?.lossVnd ? NEGATIVE : undefined }} />
          </Card>
        </Col>
      </Row>

      {totals && totals.unknownCount > 0 && (
        <Alert
          type="warning"
          showIcon
          className="mb-4"
          message={`${totals.unknownCount} giao dịch còn ngoại tệ chưa đổi nhưng chưa có tỷ giá (paid mua / mua hệ thống / QC bán) để tạm tính — không tính vào tổng lợi nhuận.`}
        />
      )}

      <Card>
        <Tabs
          activeKey={tab}
          onChange={setTab}
          items={[
            { key: 'branch', label: 'Theo chi nhánh', children: <BranchTable data={data} loading={isFetching} /> },
            { key: 'type', label: 'Theo loại giao dịch', children: <TypeTable data={data} loading={isFetching} /> },
            { key: 'day', label: 'Theo ngày', children: <DayView data={data} loading={isFetching} /> },
            {
              key: 'rows',
              label: 'Từng giao dịch',
              children: (
                <>
                  <Space className="mb-3" wrap>
                    <Select
                      className="min-w-48"
                      value={typeFilter}
                      onChange={setTypeFilter}
                      options={[{ value: 'ALL', label: 'Tất cả loại GD' }, ...TYPE_ORDER.map((t) => ({ value: t, label: TYPE_LABELS[t] }))]}
                    />
                    <Space>
                      <Switch checked={lossOnly} onChange={setLossOnly} />
                      <Typography.Text>Chỉ giao dịch lỗ</Typography.Text>
                    </Space>
                  </Space>
                  <TransactionTable rows={rows} loading={isFetching} />
                </>
              ),
            },
            {
              key: 'losses',
              label: (
                <span style={{ color: totals?.lossCount ? NEGATIVE : undefined }}>
                  <WarningOutlined /> Giao dịch lỗ ({totals?.lossCount ?? 0})
                </span>
              ),
              children: <TransactionTable rows={data?.losses ?? []} loading={isFetching} emptyText="Không có giao dịch lỗ trong kỳ" />,
            },
          ]}
        />
        <Typography.Paragraph type="secondary" className="mt-4 mb-0 text-xs!">
          <b>Lợi nhuận = tiền về (quy ra VND tại thời điểm đổi) − tiền đưa cho khách (VND).</b>{' '}
          WU/MG trả VND: chốt ngay (khấu trừ tính là lợi nhuận). WU/MG trả USD và mua ngoại tệ: giá vốn = tiền đưa khách,
          lãi chốt khi Quỹ Chung bán (giá QC bán), khớp theo thứ tự nhập trước – đổi trước toàn công ty; QC bán vượt số thu về
          thì tính tiếp qua ngày sau. Phần chưa đổi <b>tạm tính</b>: USD theo giá paid mua, ngoại tệ khác theo giá mua hệ thống.
          Bán ngoại tệ tại quầy chốt lãi ngay: USD = số lượng × (giá bán − giá paid mua); ngoại tệ khác = số lượng × (giá bán −
          giá QC bán trong ngày), QC chưa bán thì tạm tính. WU/MG paid VND chi USD: chốt lãi phần USD như bán USD.
          Chuyển tiền = phí chuyển. Ngày theo ngày nghiệp vụ, chỉ gồm giao dịch đã hoàn tất.
        </Typography.Paragraph>
      </Card>
    </PageScaffold>
  );
}

function BranchTable({ data, loading }: { data?: ProfitReportDto; loading: boolean }) {
  type Row = ProfitReportDto['byBranch'][number];
  const columns: ColumnsType<Row> = [
    { title: 'Chi nhánh', fixed: 'left', render: (_, r) => <><b>{r.branchCode}</b> · {r.branchName}</> },
    { title: 'Số GD', dataIndex: 'count', align: 'right' },
    ...TYPE_ORDER.map((type) => ({
      title: TYPE_LABELS[type],
      key: type,
      align: 'right' as const,
      render: (_: unknown, r: Row) => <ProfitValue value={r.byType[type]} />,
    })),
    { title: 'Tổng lợi nhuận', dataIndex: 'profitVnd', align: 'right', render: (v: number) => <ProfitValue value={v} strong /> },
    {
      title: 'GD lỗ',
      dataIndex: 'lossCount',
      align: 'right',
      render: (v: number, r) => (v ? <Typography.Text style={{ color: NEGATIVE }}>{v} ({formatVnd(r.lossVnd)})</Typography.Text> : 0),
    },
  ];
  const branches = data?.byBranch ?? [];
  return (
    <Table
      rowKey="branchId"
      size="small"
      loading={loading}
      pagination={false}
      scroll={{ x: 'max-content' }}
      columns={columns}
      dataSource={branches}
      locale={{ emptyText: 'Không có giao dịch trong kỳ' }}
      summary={() => (branches.length > 1 && data ? (
        <Table.Summary.Row>
          <Table.Summary.Cell index={0}><b>Cộng</b></Table.Summary.Cell>
          <Table.Summary.Cell index={1} align="right">{data.totals.count}</Table.Summary.Cell>
          {TYPE_ORDER.map((type, i) => (
            <Table.Summary.Cell key={type} index={i + 2} align="right">
              <ProfitValue value={data.byType.find((t) => t.type === type)?.profitVnd ?? 0} />
            </Table.Summary.Cell>
          ))}
          <Table.Summary.Cell index={TYPE_ORDER.length + 2} align="right"><ProfitValue value={data.totals.profitVnd} strong /></Table.Summary.Cell>
          <Table.Summary.Cell index={TYPE_ORDER.length + 3} align="right">{data.totals.lossCount}</Table.Summary.Cell>
        </Table.Summary.Row>
      ) : null)}
    />
  );
}

function TypeTable({ data, loading }: { data?: ProfitReportDto; loading: boolean }) {
  type Row = ProfitReportDto['byType'][number];
  const columns: ColumnsType<Row> = [
    { title: 'Loại giao dịch', dataIndex: 'label', render: (v, r) => <Tag color={TYPE_COLORS[r.type]}>{v}</Tag> },
    { title: 'Số GD', dataIndex: 'count', align: 'right' },
    { title: 'Giá trị giao dịch', dataIndex: 'valueVnd', align: 'right', render: (v: number) => formatVnd(v) },
    { title: 'Lợi nhuận', dataIndex: 'profitVnd', align: 'right', render: (v: number) => <ProfitValue value={v} strong /> },
    { title: 'Lãi bình quân / GD', align: 'right', render: (_, r) => (r.count ? formatVnd(Math.round(r.profitVnd / r.count)) : '—') },
    {
      title: 'GD lỗ',
      dataIndex: 'lossCount',
      align: 'right',
      render: (v: number, r) => (v ? <Typography.Text style={{ color: NEGATIVE }}>{v} ({formatVnd(r.lossVnd)})</Typography.Text> : 0),
    },
  ];
  return <Table rowKey="type" size="small" loading={loading} pagination={false} columns={columns} dataSource={data?.byType ?? []} />;
}

function DayView({ data, loading }: { data?: ProfitReportDto; loading: boolean }) {
  const days = (data?.byDay ?? []).map((d) => ({ ...d, label: dayjs(d.date).format('DD/MM') }));
  return (
    <>
      {days.length > 1 && (
        <div aria-label="Biểu đồ lợi nhuận theo ngày" className="mb-4">
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={days} margin={{ top: 8, right: 8, left: 8, bottom: 0 }} barCategoryGap={2}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
              <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} />
              <YAxis tickLine={false} axisLine={false} fontSize={12} tickFormatter={(v: number) => `${formatNumber(v / 1_000_000, 1)}M`} />
              <ReferenceLine y={0} stroke="#94a3b8" />
              <Tooltip
                cursor={{ fill: 'rgba(148,163,184,0.12)' }}
                formatter={(v: number) => [formatVnd(v), 'Lợi nhuận']}
                labelFormatter={(label) => `Ngày ${label}`}
              />
              <Bar dataKey="profitVnd" name="Lợi nhuận" radius={[4, 4, 4, 4]} maxBarSize={28}>
                {days.map((d) => <Cell key={d.date} fill={d.profitVnd < 0 ? NEGATIVE : POSITIVE} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      <Table
        rowKey="date"
        size="small"
        loading={loading}
        pagination={false}
        dataSource={days}
        locale={{ emptyText: 'Không có giao dịch trong kỳ' }}
        columns={[
          { title: 'Ngày', dataIndex: 'date', render: (v: string) => dayjs(v).format('DD/MM/YYYY') },
          { title: 'Số GD', dataIndex: 'count', align: 'right' },
          { title: 'Lợi nhuận', dataIndex: 'profitVnd', align: 'right', render: (v: number) => <ProfitValue value={v} strong /> },
          {
            title: 'GD lỗ',
            dataIndex: 'lossCount',
            align: 'right',
            render: (v: number, r) => (v ? <Typography.Text style={{ color: NEGATIVE }}>{v} ({formatVnd(r.lossVnd)})</Typography.Text> : 0),
          },
        ]}
      />
    </>
  );
}

function TransactionTable({ rows, loading, emptyText }: { rows: ProfitRow[]; loading: boolean; emptyText?: string }) {
  const columns: ColumnsType<ProfitRow> = [
    { title: 'Ngày', dataIndex: 'businessDate', width: 100, render: (v: string) => dayjs(v).format('DD/MM/YYYY') },
    { title: 'Chi nhánh', dataIndex: 'branchCode', width: 90 },
    { title: 'Loại', dataIndex: 'typeLabel', width: 150, render: (v, r) => <Tag color={TYPE_COLORS[r.type]}>{v}</Tag> },
    { title: 'Số GD', dataIndex: 'transactionNo' },
    { title: 'MTCN / Ref', dataIndex: 'reference' },
    { title: 'Khách hàng', dataIndex: 'customerName', render: (v: string | null) => v ?? '—' },
    { title: 'Số lượng', dataIndex: 'volume', align: 'right' },
    {
      title: 'Lợi nhuận',
      dataIndex: 'profitVnd',
      align: 'right',
      sorter: (a, b) => (a.profitVnd ?? 0) - (b.profitVnd ?? 0),
      render: (v: number | null) => <ProfitValue value={v} strong />,
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      render: (v: ProfitStatus) => <Tag color={STATUS_TAGS[v].color}>{STATUS_TAGS[v].label}</Tag>,
    },
    { title: 'Cách tính', dataIndex: 'basis', render: (v: string) => <Typography.Text type="secondary" className="text-xs!">{v}</Typography.Text> },
  ];
  return (
    <Table
      rowKey="id"
      size="small"
      loading={loading}
      scroll={{ x: 'max-content' }}
      pagination={{ pageSize: 50, hideOnSinglePage: true, showSizeChanger: false }}
      columns={columns}
      dataSource={rows}
      rowClassName={(r) => (r.profitVnd != null && r.profitVnd < 0 ? 'bg-red-50' : '')}
      locale={{ emptyText: emptyText ?? 'Không có giao dịch' }}
    />
  );
}
