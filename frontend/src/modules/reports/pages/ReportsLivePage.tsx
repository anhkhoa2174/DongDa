// Báo cáo tổng hợp — nối API thật (/reports/summary)
import { Card, Col, Row, Table, Tag } from 'antd';
import { BarChartOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { PageScaffold } from '@/shared/components/PageScaffold';
import { OperationalOverviewCard } from '@/shared/components/OperationalOverviewCard';
import { formatNumber } from '@/shared/utils/formatters';
import { useSummary } from '../hooks/useSummary';
import type { ProviderStat, SummaryDto } from '../api/summary.api';

const vnd = (n: number) => formatNumber(n, 2);
type ProviderRow = ProviderStat & { key: string; name: string };
type DebtRow = SummaryDto['debt']['items'][number];

export function ReportsLivePage() {
  const { data, isLoading } = useSummary();
  const t = data?.transactions;

  const provRows: ProviderRow[] = [
    { key: 'WU', name: 'Western Union', ...(t?.wu ?? { count: 0, totalUsd: 0, totalVnd: 0, transactionValueVnd: 0, debtGeneratedUsd: 0, debtGeneratedVnd: 0 }) },
    { key: 'MG', name: 'MoneyGram', ...(t?.mg ?? { count: 0, totalUsd: 0, totalVnd: 0, transactionValueVnd: 0, debtGeneratedUsd: 0, debtGeneratedVnd: 0 }) },
  ];
  const provCols: ColumnsType<ProviderRow> = [
    { title: 'Dịch vụ', dataIndex: 'name' },
    { title: 'Số GD', dataIndex: 'count', align: 'right' },
    { title: 'Giá trị giao dịch', dataIndex: 'transactionValueVnd', align: 'right', render: (v) => `${vnd(v)} VND` },
    {
      title: 'Công nợ phát sinh',
      align: 'right',
      render: (_, row) => (
        <div>
          {row.debtGeneratedUsd > 0 && <div>{vnd(row.debtGeneratedUsd)} USD</div>}
          {row.debtGeneratedVnd > 0 && <div>{vnd(row.debtGeneratedVnd)} VND</div>}
          {!row.debtGeneratedUsd && !row.debtGeneratedVnd && 'Không phát sinh'}
        </div>
      ),
    },
  ];

  const debtCols: ColumnsType<DebtRow> = [
    { title: 'Đối tác', dataIndex: 'provider', render: (v) => <Tag>{v}</Tag> },
    { title: 'Loại tiền', dataIndex: 'currency' },
    { title: 'Còn nợ', dataIndex: 'outstanding', align: 'right', render: vnd },
    { title: 'Trạng thái', dataIndex: 'status', render: (v) => <Tag color={v === 'SETTLED' ? 'green' : v === 'PARTIALLY_SETTLED' ? 'blue' : 'gold'}>{v}</Tag> },
  ];

  return (
    <PageScaffold
      title="Báo cáo tổng hợp"
      description="Tổng hợp WU/MG, ngoại tệ, quỹ, ngân hàng, công nợ từ dữ liệu thực tế."
      moduleName="reports"
      bannerContent={<OperationalOverviewCard embedded showHeader={false} loading={isLoading} eyebrow="Tổng quan báo cáo" title="Quỹ và giao dịch" icon={<BarChartOutlined />} metrics={[
        { label: 'Quỹ VND', value: `${vnd(data?.cash.vnd ?? 0)} VND` },
        { label: 'Quỹ USD', value: `${vnd(data?.cash.usd ?? 0)} USD` },
        { label: 'FX mua/bán', value: `${t?.fx.buyCount ?? 0}/${t?.fx.sellCount ?? 0}` },
      ]} />}
    >
      <Card title="Báo cáo WU / MoneyGram" size="small" className="mt-4">
        <Table rowKey="key" size="small" pagination={false} loading={isLoading} columns={provCols} dataSource={provRows} />
      </Card>

      <Row gutter={16} className="mt-4">
        <Col span={24}>
          <Card title="Công nợ" size="small">
            <Table rowKey={(r) => r.provider + r.currency} size="small" pagination={false}
              columns={debtCols} dataSource={data?.debt.items ?? []} />
          </Card>
        </Col>
      </Row>
    </PageScaffold>
  );
}
