// Điểm tỷ lệ đóng góp — cá nhân & chi nhánh theo ngày/tháng/năm (/reports/contribution). Chỉ Admin.
import { TeamOutlined, TrophyOutlined } from '@ant-design/icons';
import { Alert, Card, Col, DatePicker, Progress, Row, Segmented, Select, Space, Statistic, Table, Tabs, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs, { type Dayjs } from 'dayjs';
import { useMemo, useState } from 'react';
import { PageScaffold } from '@/shared/components/PageScaffold';
import { getApiErrorMessage } from '@/shared/utils/errors';
import { formatVnd } from '@/shared/utils/formatters';
import {
  formatContributionScore,
  type ContributionBranch,
  type ContributionIndividual,
  type ContributionPeriod,
  type ContributionTransaction,
} from '../api/contribution.api';
import { useContributionReport } from '../hooks/useContribution';

const formatDate = (value: string) => dayjs(value).format('DD/MM/YYYY');

const NEGATIVE = '#dc2626';
const POSITIVE = '#16a34a';

const PERIOD_OPTIONS = [
  { label: 'Ngày', value: 'day' },
  { label: 'Tháng', value: 'month' },
  { label: 'Năm', value: 'year' },
];
const DATE_FORMATS: Record<ContributionPeriod, string> = { day: 'DD/MM/YYYY', month: 'MM/YYYY', year: 'YYYY' };

type IndividualRow = ContributionIndividual & { rank: number; transactions: ContributionTransaction[] };
type BranchRow = ContributionBranch & { rank: number };

function Score({ value }: { value: number | null }) {
  if (value == null) return <Typography.Text type="secondary">—</Typography.Text>;
  return (
    <div className="min-w-32">
      <Typography.Text strong style={{ color: value < 0 ? NEGATIVE : undefined }}>
        {formatContributionScore(value)} điểm
      </Typography.Text>
      <Progress
        percent={Math.max(0, Math.min(100, value))}
        showInfo={false}
        size="small"
        strokeColor={value < 0 ? NEGATIVE : undefined}
      />
    </div>
  );
}

function Profit({ value }: { value: number }) {
  return <Typography.Text style={{ color: value < 0 ? NEGATIVE : value > 0 ? POSITIVE : undefined }}>{formatVnd(value)}</Typography.Text>;
}

export function ContributionScorePage() {
  const [period, setPeriod] = useState<ContributionPeriod>('month');
  const [anchor, setAnchor] = useState<Dayjs>(dayjs());
  const [branchId, setBranchId] = useState<string | undefined>();
  const params = useMemo(() => ({ period, date: anchor.format('YYYY-MM-DD') }), [period, anchor]);
  const { data, isFetching, error } = useContributionReport(params);

  const branchOptions = useMemo(
    () => (data?.branches ?? []).map((b) => ({ value: b.branchId, label: `${b.branchCode} - ${b.branchName}` })),
    [data?.branches],
  );

  // Lọc chi nhánh: điểm cá nhân chỉ tính phần GD tại chi nhánh đó (cộng lại = điểm chi nhánh).
  const individuals = useMemo<IndividualRow[]>(() => {
    if (!data) return [];
    const txByUser = new Map<string, ContributionTransaction[]>();
    for (const tx of data.transactions) {
      if (branchId && tx.branchId !== branchId) continue;
      txByUser.set(tx.userId, [...(txByUser.get(tx.userId) ?? []), tx]);
    }
    return data.individuals
      .filter((person) => txByUser.has(person.userId))
      .map((person) => {
        const transactions = txByUser.get(person.userId)!;
        if (!branchId) return { ...person, transactions, rank: 0 };
        const profitVnd = transactions.reduce((sum, tx) => sum + tx.profitVnd, 0);
        return {
          ...person,
          transactions,
          count: transactions.length,
          profitVnd,
          score: data.scorable ? transactions.reduce((sum, tx) => sum + (tx.score ?? 0), 0) : null,
          rank: 0,
        };
      })
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || b.profitVnd - a.profitVnd)
      .map((person, index) => ({ ...person, rank: index + 1 }));
  }, [branchId, data]);

  const branches = useMemo<BranchRow[]>(
    () => (data?.branches ?? [])
      .map((branch, index) => ({ ...branch, rank: index + 1 }))
      .filter((branch) => !branchId || branch.branchId === branchId),
    [branchId, data?.branches],
  );

  const branchCode = useMemo(
    () => new Map((data?.branches ?? []).map((b) => [b.branchId, b.branchCode])),
    [data?.branches],
  );

  const transactionColumns: ColumnsType<ContributionTransaction> = [
    { title: 'Mã GD', dataIndex: 'transactionNo', render: (v: string) => <Typography.Text code>{v}</Typography.Text> },
    { title: 'Loại', dataIndex: 'typeLabel', render: (v: string) => <Tag>{v}</Tag> },
    { title: 'Ngày', dataIndex: 'businessDate', render: (v: string) => formatDate(v) },
    { title: 'Chi nhánh', dataIndex: 'branchId', render: (v: string) => branchCode.get(v) ?? '—' },
    { title: 'Lợi nhuận', dataIndex: 'profitVnd', align: 'right', render: (v: number) => <Profit value={v} /> },
    { title: 'Điểm', dataIndex: 'score', align: 'right', render: (v: number | null) => formatContributionScore(v) },
  ];

  const individualColumns: ColumnsType<IndividualRow> = [
    { title: 'Hạng', dataIndex: 'rank', width: 70, render: (v: number) => <Typography.Text strong>#{v}</Typography.Text> },
    { title: 'Nhân viên', dataIndex: 'name', render: (v: string) => <Typography.Text strong>{v}</Typography.Text> },
    {
      title: 'Chi nhánh',
      dataIndex: 'branches',
      render: (list: IndividualRow['branches']) => (
        <Space size={4} wrap>{list.map((b) => <Tag key={b.id}>{b.code}</Tag>)}</Space>
      ),
    },
    { title: 'Số GD', dataIndex: 'count', align: 'right', width: 90 },
    { title: 'Lợi nhuận', dataIndex: 'profitVnd', align: 'right', render: (v: number) => <Profit value={v} /> },
    { title: 'Điểm đóng góp', dataIndex: 'score', width: 200, render: (v: number | null) => <Score value={v} /> },
  ];

  const branchColumns: ColumnsType<BranchRow> = [
    { title: 'Hạng', dataIndex: 'rank', width: 70, render: (v: number) => <Typography.Text strong>#{v}</Typography.Text> },
    {
      title: 'Chi nhánh',
      dataIndex: 'branchName',
      render: (_: string, b) => <Space><Tag>{b.branchCode}</Tag><Typography.Text strong>{b.branchName}</Typography.Text></Space>,
    },
    { title: 'Nhân viên có GD', dataIndex: 'memberCount', align: 'right', width: 140 },
    { title: 'Số GD', dataIndex: 'count', align: 'right', width: 90 },
    { title: 'Lợi nhuận', dataIndex: 'profitVnd', align: 'right', render: (v: number) => <Profit value={v} /> },
    { title: 'Điểm đóng góp', dataIndex: 'score', width: 200, render: (v: number | null) => <Score value={v} /> },
  ];

  const scoredTransactions = branchId
    ? (data?.transactions ?? []).filter((tx) => tx.branchId === branchId).length
    : data?.transactions.length ?? 0;

  return (
    <PageScaffold
      title="Điểm tỷ lệ đóng góp"
      description="Chỉ Admin xem — không thông báo cho cá nhân. Điểm = lợi nhuận ÷ tổng lợi nhuận toàn hệ thống trong kỳ × 100 (gồm phần tạm tính)."
      moduleName="reports"
    >
      <Space direction="vertical" size={16} className="w-full">
        <Card size="small">
          <Row gutter={[12, 12]} align="middle">
            <Col xs={24} md={6}>
              <Segmented block value={period} options={PERIOD_OPTIONS} onChange={(v) => setPeriod(v as ContributionPeriod)} />
            </Col>
            <Col xs={24} md={6}>
              <DatePicker
                className="w-full"
                picker={period === 'day' ? 'date' : period}
                format={DATE_FORMATS[period]}
                value={anchor}
                allowClear={false}
                onChange={(value) => value && setAnchor(value)}
              />
            </Col>
            <Col xs={24} md={8}>
              <Select
                className="w-full"
                allowClear
                placeholder="Toàn hệ thống"
                value={branchId}
                onChange={setBranchId}
                options={branchOptions}
              />
            </Col>
            <Col xs={24} md={4}>
              <Typography.Text type="secondary">
                {data ? `${formatDate(data.dateFrom)} – ${formatDate(data.dateTo)}` : ''}
              </Typography.Text>
            </Col>
          </Row>
        </Card>

        {error && <Alert type="error" showIcon message={getApiErrorMessage(error, 'Không thể tải điểm tỷ lệ đóng góp')} />}
        {data && !data.scorable && (
          <Alert
            type="warning"
            showIcon
            message="Chưa chấm được điểm"
            description="Tổng lợi nhuận toàn hệ thống trong kỳ chưa dương (chưa có giao dịch hoặc đang lỗ) nên không chia được."
          />
        )}

        <Row gutter={[16, 16]}>
          <Col xs={24} sm={12} xl={8}>
            <Card size="small"><Statistic title="Tổng lợi nhuận toàn hệ thống (mẫu số)" value={data?.systemProfitVnd ?? 0} formatter={(v) => formatVnd(Number(v))} loading={isFetching && !data} /></Card>
          </Col>
          <Col xs={24} sm={12} xl={8}>
            <Card size="small"><Statistic title="Nhân viên có điểm" prefix={<TeamOutlined />} value={individuals.length} loading={isFetching && !data} /></Card>
          </Col>
          <Col xs={24} sm={12} xl={8}>
            <Card size="small"><Statistic title="Giao dịch được tính điểm" prefix={<TrophyOutlined />} value={scoredTransactions} loading={isFetching && !data} /></Card>
          </Col>
        </Row>

        <Card size="small">
          <Tabs
            items={[
              {
                key: 'individual',
                label: 'Cá nhân',
                children: (
                  <Table
                    rowKey="userId"
                    size="small"
                    loading={isFetching}
                    columns={individualColumns}
                    dataSource={individuals}
                    pagination={individuals.length > 20 ? { pageSize: 20 } : false}
                    expandable={{
                      expandedRowRender: (person) => (
                        <Table
                          rowKey="id"
                          size="small"
                          columns={transactionColumns}
                          dataSource={person.transactions}
                          pagination={person.transactions.length > 10 ? { pageSize: 10 } : false}
                        />
                      ),
                    }}
                    locale={{ emptyText: 'Chưa có giao dịch được tính điểm trong kỳ' }}
                  />
                ),
              },
              {
                key: 'branch',
                label: 'Chi nhánh',
                children: (
                  <Table
                    rowKey="branchId"
                    size="small"
                    loading={isFetching}
                    columns={branchColumns}
                    dataSource={branches}
                    pagination={false}
                    locale={{ emptyText: 'Chưa có giao dịch được tính điểm trong kỳ' }}
                  />
                ),
              },
            ]}
          />
          <Typography.Paragraph type="secondary" className="mt-4 mb-0 text-xs!">
            Điểm mỗi giao dịch = lợi nhuận giao dịch ÷ tổng lợi nhuận toàn hệ thống trong kỳ × 100. Điểm cá nhân = tổng điểm các
            giao dịch người đó tạo; điểm chi nhánh = tổng điểm các giao dịch tại chi nhánh. Ngày/tháng/năm đều tính lại trên tổng
            của kỳ (tổng điểm = 100). Lợi nhuận gồm phần đã chốt và tạm tính nên điểm thay đổi khi Quỹ Chung bán hoặc tỷ giá đổi.
            Không tính phiếu Quỹ Chung mua ngoại tệ và giao dịch chưa tạm tính được; giao dịch lỗ cho điểm âm.
          </Typography.Paragraph>
        </Card>
      </Space>
    </PageScaffold>
  );
}
