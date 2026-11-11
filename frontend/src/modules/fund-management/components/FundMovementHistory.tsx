import { ArrowRightOutlined, SwapOutlined } from '@ant-design/icons';
import { Empty, Flex, Input, List, Modal, Select, Space, Table, Tag, Typography, theme } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMemo, useState } from 'react';
import { SectionContainer } from '@/shared/components/SectionContainer';
import { SectionCardTitle } from '@/shared/components/SectionCardTitle';
import { formatCurrency, formatDateTime } from '@/shared/utils/formatters';
import type { FundMovementHistoryDto } from '../api/centralFund.api';
import { groupFundHistory, summarizeFundFlows } from '../model/fund-history';

const sourceLabels = { CASH: 'Tiền mặt', BANK: 'Ngân hàng', FUND_TRANSFER: 'Tiếp quỹ' };
const incoming = (row: FundMovementHistoryDto) => row.kind === 'RECEIPT' || row.kind === 'TRANSFER_IN';
const money = (amount: number, currency: string) => formatCurrency(amount, currency, currency === 'VND' ? 0 : 2);
function taskTitle(rows: FundMovementHistoryDto[], taskNo: string) {
  if (taskNo.startsWith('QDA-MUA-')) return 'Mua ngoại tệ';
  if (taskNo.startsWith('QDA-BAN-')) return 'Bán ngoại tệ';
  if (/^(HOAN-UNG-|ADV-SETTLE-)/.test(taskNo)) return 'Hoàn tạm ứng';
  if (taskNo.startsWith('DEBT-')) return 'Thanh toán công nợ';
  if (rows.some((row) => row.sourceType === 'FUND_TRANSFER')) return 'Tiếp quỹ';
  if (taskNo.startsWith('CKNB-')) return 'Chuyển khoản nội bộ';
  return rows.every(incoming) ? 'Thu tiền' : rows.every((row) => !incoming(row)) ? 'Chi tiền' : 'Luân chuyển tiền';
}

function FlowSummary({ items, inflow }: { items: FundMovementHistoryDto[]; inflow: boolean }) {
  const { token } = theme.useToken();
  const totals = summarizeFundFlows(items, inflow);
  return <Flex vertical gap={token.marginXXS} style={{ flex: '1 1 180px', minWidth: 0 }}>
    <Typography.Text type="secondary">{inflow ? 'Tiền vào' : 'Tiền ra'}</Typography.Text>
    {totals.length ? totals.map(([currency, amount]) => <Typography.Text key={currency} strong style={{ color: inflow ? token.colorSuccess : token.colorError, overflowWrap: 'anywhere' }}>{money(amount, currency)}</Typography.Text>) : <Typography.Text>—</Typography.Text>}
  </Flex>;
}

export function FundMovementHistory({ items, loading, branchNames }: {
  items: FundMovementHistoryDto[];
  loading: boolean;
  branchNames: Record<string, string>;
}) {
  const { token } = theme.useToken();
  const [search, setSearch] = useState('');
  const [source, setSource] = useState<string>();
  const [selectedId, setSelectedId] = useState<string>();
  const [page, setPage] = useState(1);
  const groups = useMemo(() => groupFundHistory(items), [items]);
  const selected = groups.find((group) => group.id === selectedId);
  const filtered = groups.filter((group) => {
    const query = search.trim().toLocaleLowerCase('vi');
    return (!source || group.rows.some((row) => row.sourceType === source))
      && (!query || [group.documentNo, ...group.rows.flatMap((row) => [row.documentNo, row.note ?? '', row.currencyCode, branchNames[row.branchId] ?? '', branchNames[row.counterpartyBranchId ?? ''] ?? ''])].join(' ').toLocaleLowerCase('vi').includes(query));
  });
  const columns: ColumnsType<FundMovementHistoryDto> = [
    { title: 'Phiếu / nguồn', key: 'document', render: (_, row) => <Flex vertical><Typography.Text code>{row.documentNo}</Typography.Text><Typography.Text type="secondary">{sourceLabels[row.sourceType]} · {branchNames[row.branchId] ?? row.branchId}{row.counterpartyBranchId ? ` · Đối ứng: ${branchNames[row.counterpartyBranchId] ?? row.counterpartyBranchId}` : ''}</Typography.Text></Flex> },
    { title: 'Tiền vào', key: 'in', align: 'right', render: (_, row) => incoming(row) ? <Typography.Text style={{ color: token.colorSuccess }}>{money(row.amount, row.currencyCode)}</Typography.Text> : '—' },
    { title: 'Tiền ra', key: 'out', align: 'right', render: (_, row) => !incoming(row) ? <Typography.Text style={{ color: token.colorError }}>{money(row.amount, row.currencyCode)}</Typography.Text> : '—' },
    { title: 'Trạng thái', dataIndex: 'status', render: (status: string) => <Tag>{status}</Tag> },
    { title: 'Nội dung', dataIndex: 'note', render: (note: string | null) => note || '—' },
    { title: 'Thời gian', dataIndex: 'occurredAt', render: formatDateTime },
  ];
  return <>
    <SectionContainer title={<SectionCardTitle icon={<SwapOutlined />}>Lịch sử biến động quỹ</SectionCardTitle>} extra={<Typography.Text type="secondary">{filtered.length} tác vụ</Typography.Text>} tone="subtle">
      <Flex wrap gap={token.marginSM} style={{ marginBottom: token.margin }}>
        <Input.Search allowClear placeholder="Tìm phiếu, nội dung, loại tiền..." value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} style={{ flex: '2 1 240px' }} />
        <Select allowClear placeholder="Tất cả nguồn" aria-label="Lọc nguồn biến động" value={source} onChange={(value) => { setSource(value); setPage(1); }} options={Object.entries(sourceLabels).map(([value, label]) => ({ value, label }))} style={{ flex: '1 1 180px' }} />
      </Flex>
      <List loading={loading} dataSource={filtered} locale={{ emptyText: <Empty description="Chưa có tác vụ phù hợp" /> }} pagination={{ current: Math.min(page, Math.max(1, Math.ceil(filtered.length / 10))), pageSize: 10, onChange: setPage, showSizeChanger: false }} split={false} renderItem={(group) => <List.Item style={{ display: 'block', padding: `0 0 ${token.paddingSM}px` }}>
        <SectionContainer hoverable role="button" tabIndex={0} aria-label={`Xem tác vụ ${group.documentNo}`} onClick={() => setSelectedId(group.id)} onKeyDown={(event) => { if (event.target === event.currentTarget && ['Enter', ' '].includes(event.key)) { event.preventDefault(); setSelectedId(group.id); } }} styles={{ body: { padding: token.padding } }}>
          <Flex wrap align="center" gap={token.margin}>
            <Flex vertical gap={token.marginXXS} style={{ flex: '2 1 240px', minWidth: 0 }}>
              <Typography.Text strong>{taskTitle(group.rows, group.documentNo)}</Typography.Text>
              <Typography.Text style={{ overflowWrap: 'anywhere' }}>{group.documentNo}</Typography.Text>
              <Typography.Text type="secondary">{formatDateTime(group.occurredAt)} · {group.rows.length} dòng</Typography.Text>
              <Space wrap size={[token.marginXS, token.marginXXS]}>{[...new Set(group.rows.map((row) => sourceLabels[row.sourceType]))].map((label) => <Tag key={label}>{label}</Tag>)}{[...new Set(group.rows.map((row) => row.status))].map((status) => <Tag key={status}>{status}</Tag>)}</Space>
            </Flex>
            <FlowSummary items={group.rows} inflow />
            <FlowSummary items={group.rows} inflow={false} />
            <ArrowRightOutlined aria-hidden style={{ color: token.colorTextSecondary }} />
          </Flex>
        </SectionContainer>
      </List.Item>} />
    </SectionContainer>
    <Modal open={Boolean(selected)} title="Chi tiết biến động quỹ" footer={null} onCancel={() => setSelectedId(undefined)} width={1040} style={{ maxWidth: 'calc(100vw - 24px)', top: 24 }} destroyOnClose>
      {selected && <Flex vertical gap={token.margin}>
        <Typography.Text strong style={{ overflowWrap: 'anywhere' }}>{selected.documentNo}</Typography.Text>
        <Flex wrap gap={token.margin}><FlowSummary items={selected.rows} inflow /><FlowSummary items={selected.rows} inflow={false} /></Flex>
        <Table key={selected.id} rowKey="id" dataSource={selected.rows} columns={columns} size="small" pagination={{ pageSize: 10, showSizeChanger: false }} scroll={{ x: 900 }} />
      </Flex>}
    </Modal>
  </>;
}
