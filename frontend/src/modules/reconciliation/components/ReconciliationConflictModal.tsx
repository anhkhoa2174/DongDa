import { Alert, Modal, Table, Typography } from 'antd';
import type { ReconciliationConflict } from '../model/reconciliation-conflicts';

const fieldLabels: Record<string, string> = {
  status: 'Trạng thái', provider: 'WU/MG', reference: 'MTCN / Reference', paidCurrency: 'Paid Currency', amount: 'Số tiền Paid',
};

export function ReconciliationConflictModal({ conflicts, onClose }: {
  conflicts: ReconciliationConflict[];
  onClose: () => void;
}) {
  const rows = conflicts.flatMap((conflict) => conflict.changes.map((change) => ({
    ...change, transactionId: conflict.transactionId, reference: conflict.reference,
    key: `${conflict.transactionId}:${change.field}`,
  })));
  return (
    <Modal open={conflicts.length > 0} title="Giao dịch đã thay đổi — chưa chốt Final" onCancel={onClose}
      footer={null} width={960} style={{ maxWidth: 'calc(100vw - 24px)' }} destroyOnClose>
      <Alert type="warning" showIcon message={`${conflicts.length} giao dịch thay đổi. Lần Final này đã rollback; các bản nguồn vẫn được giữ nguyên.`} style={{ marginBottom: 16 }} />
      <Table rowKey="key" size="small" dataSource={rows} pagination={{ pageSize: 10, showSizeChanger: false }}
        columns={[
          { title: 'MTCN / Reference', dataIndex: 'reference', render: (value, row) => <Typography.Text style={{ overflowWrap: 'anywhere' }} title={row.transactionId}>{value}</Typography.Text> },
          { title: 'Trường thay đổi', dataIndex: 'field', render: (value: string) => fieldLabels[value] ?? value },
          { title: 'Trước', dataIndex: 'before', render: (value: string | null) => <Typography.Text style={{ overflowWrap: 'anywhere' }}>{value ?? 'Không tồn tại'}</Typography.Text> },
          { title: 'Hiện tại', dataIndex: 'current', render: (value: string | null) => <Typography.Text type="danger" style={{ overflowWrap: 'anywhere' }}>{value ?? 'Không tồn tại'}</Typography.Text> },
        ]}
      />
    </Modal>
  );
}
