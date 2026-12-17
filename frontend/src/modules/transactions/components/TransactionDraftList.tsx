import { DeleteOutlined, EditOutlined } from '@ant-design/icons';
import { Button, Empty, Popconfirm, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useNavigate } from 'react-router-dom';
import { formatDateTime } from '@/shared/utils/formatters';
import {
  TRANSACTION_DRAFT_META,
  useTransactionDraftStore,
  type TransactionDraft,
} from '../model/transactionDraft.store';
import { useMyTransactionDrafts } from '../hooks/useTransactionDraft';

export function TransactionDraftList({ canCreate }: { canCreate: boolean }) {
  const navigate = useNavigate();
  const drafts = useMyTransactionDrafts();
  const remove = useTransactionDraftStore((state) => state.remove);

  const columns: ColumnsType<TransactionDraft> = [
    {
      title: 'Loại',
      dataIndex: 'type',
      width: 170,
      render: (type: TransactionDraft['type']) => <Tag>{TRANSACTION_DRAFT_META[type].label}</Tag>,
    },
    { title: 'Nháp', dataIndex: 'title', render: (title: string) => <Typography.Text strong>{title}</Typography.Text> },
    { title: 'Lưu lúc', dataIndex: 'updatedAt', width: 180, render: (value: string) => formatDateTime(value) },
    {
      title: '',
      key: 'actions',
      width: 220,
      render: (_, draft) => (
        <Space size={4}>
          <Button
            type="primary"
            size="small"
            icon={<EditOutlined />}
            disabled={!canCreate}
            onClick={() => navigate(`${TRANSACTION_DRAFT_META[draft.type].path}?draft=${draft.id}`)}
          >
            Tạo từ nháp
          </Button>
          <Popconfirm title="Xóa nháp này?" okText="Xóa" cancelText="Hủy" onConfirm={() => remove(draft.id)}>
            <Button danger type="text" size="small" icon={<DeleteOutlined />}>Xóa</Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <Table
      rowKey="id"
      size="small"
      columns={columns}
      dataSource={drafts}
      pagination={drafts.length > 10 ? { pageSize: 10 } : false}
      locale={{ emptyText: <Empty description='Chưa có nháp — bấm "Lưu nháp" trong form giao dịch' /> }}
    />
  );
}
