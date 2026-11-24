import { Alert, Flex, Table, Typography, theme } from 'antd';
import type { FundReconLineDto } from '../api/reconciliation.api';
import { formatCurrency, formatNumber } from '@/shared/utils/formatters';

export function FundReconDenominations({ line }: { line: FundReconLineDto }) {
  const { token } = theme.useToken();
  const money = (amount: number) => formatCurrency(amount, line.currencyCode, line.currencyCode === 'VND' ? 0 : 2);
  const denominations = line.denominations ?? [];
  const rows = denominations.filter((item) => item.quantity > 0)
    .sort((first, second) => second.denomination - first.denomination);
  const total = rows.reduce((sum, item) => sum + item.amount, 0);

  if (!denominations.length) {
    return <Typography.Text type="secondary">Phiếu này chưa lưu chi tiết mệnh giá {line.currencyCode}.</Typography.Text>;
  }

  return (
    <Flex vertical gap={token.marginSM}>
      <Typography.Text strong>Chi tiết mệnh giá {line.currencyCode}</Typography.Text>
      <Table
        rowKey="denomination"
        size="small"
        dataSource={rows}
        pagination={false}
        locale={{ emptyText: 'Không có tờ tiền được ghi nhận' }}
        columns={[
          { title: 'Mệnh giá', dataIndex: 'denomination', render: money },
          { title: 'Số tờ', dataIndex: 'quantity', align: 'right', render: (quantity: number) => formatNumber(quantity, 0) },
          { title: 'Thành tiền', dataIndex: 'amount', align: 'right', render: money },
        ]}
        summary={() => (
          <Table.Summary.Row>
            <Table.Summary.Cell index={0}><Typography.Text strong>Tổng</Typography.Text></Table.Summary.Cell>
            <Table.Summary.Cell index={1} align="right">{formatNumber(rows.reduce((sum, item) => sum + item.quantity, 0), 0)} tờ</Table.Summary.Cell>
            <Table.Summary.Cell index={2} align="right"><Typography.Text strong>{money(total)}</Typography.Text></Table.Summary.Cell>
          </Table.Summary.Row>
        )}
      />
      {Math.abs(total - line.physicalActual) >= 0.01 && (
        <Alert type="warning" showIcon message={`Tổng mệnh giá ${money(total)} khác số thực đếm trên phiếu ${money(line.physicalActual)}.`} />
      )}
    </Flex>
  );
}
