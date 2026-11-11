import { DeleteOutlined, ReloadOutlined, UndoOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, ConfigProvider, Flex, Input, Modal, Popconfirm, Table, Typography, theme } from 'antd';
import axios from 'axios';
import { useState } from 'react';
import { httpClient } from '../api/httpClient';

type Resource = 'users' | 'branches' | 'bank-accounts';
type TrashItem = { id: string; name: string; detail: string };

const resources = {
  users: {
    title: 'Tài khoản người dùng',
    list: async (): Promise<TrashItem[]> => {
      const { data } = await httpClient.get<{ id: string; fullName: string; username: string; role: string }[]>('/users', { params: { isActive: false } });
      return data.map((row) => ({ id: row.id, name: row.fullName, detail: `${row.username} · ${row.role}` }));
    },
    restore: (id: string) => httpClient.patch(`/users/${id}`, { isActive: true }),
    remove: (id: string) => httpClient.delete(`/users/${id}`),
    keys: [['user-management'], ['notifications']],
  },
  branches: {
    title: 'Chi nhánh',
    list: async (): Promise<TrashItem[]> => {
      const { data } = await httpClient.get<{ id: string; name: string; code: string }[]>('/branches/trash');
      return data.map((row) => ({ id: row.id, name: row.name, detail: row.code }));
    },
    restore: (id: string) => httpClient.patch(`/branches/${id}/restore`),
    remove: (id: string) => httpClient.delete(`/branches/${id}`),
    keys: [['branches'], ['branch-monitoring'], ['dashboard']],
  },
  'bank-accounts': {
    title: 'Tài khoản ngân hàng',
    list: async (): Promise<TrashItem[]> => {
      const { data } = await httpClient.get<{ id: string; accountName: string; accountNo: string; bankCode: string; currencyCode: string }[]>('/bank/accounts/trash');
      return data.map((row) => ({ id: row.id, name: `${row.bankCode}-${row.accountName}`, detail: `${row.accountNo} · ${row.currencyCode}` }));
    },
    restore: (id: string) => httpClient.patch(`/bank/accounts/${id}/restore`),
    remove: (id: string) => httpClient.delete(`/bank/accounts/${id}`),
    keys: [['bank'], ['fund'], ['dashboard']],
  },
};

function errorMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    const value = error.response?.data?.message;
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) return value.join(', ');
  }
  return 'Không thể hoàn tất thao tác. Vui lòng thử lại.';
}

export function EntityTrashButton({ resource }: { resource: Resource }) {
  const { token } = theme.useToken();
  const { message } = App.useApp();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const config = resources[resource];
  const query = useQuery({ queryKey: ['trash', resource], queryFn: config.list, enabled: open });
  const restore = useMutation({
    mutationFn: config.restore,
    onSuccess: async () => {
      message.success('Đã phục hồi');
      await Promise.all([['trash', resource], ...config.keys].map((queryKey) => client.invalidateQueries({ queryKey })));
    },
    onError: (error) => message.error(errorMessage(error)),
  });
  const remove = useMutation({
    mutationFn: config.remove,
    onSuccess: async () => {
      message.success('Đã xóa vĩnh viễn');
      await Promise.all([['trash', resource], ...config.keys].map((queryKey) => client.invalidateQueries({ queryKey })));
    },
    onError: (error) => message.error(errorMessage(error)),
  });
  const keyword = search.trim().toLocaleLowerCase('vi');
  const items = (query.data ?? []).filter((item) => `${item.name} ${item.detail}`.toLocaleLowerCase('vi').includes(keyword));
  return <>
    <Button icon={<DeleteOutlined />} onClick={() => { setSearch(''); setOpen(true); void query.refetch(); }}>Thùng rác</Button>
    <ConfigProvider theme={{ inherit: false, algorithm: theme.defaultAlgorithm, token: { colorPrimary: token.colorPrimary, borderRadius: token.borderRadius, borderRadiusLG: token.borderRadiusLG, paddingLG: token.paddingLG, fontFamily: token.fontFamily }, components: { Button: { primaryColor: '#111827' } } }}>
    <Modal title={`Thùng rác · ${config.title}`} open={open} onCancel={() => setOpen(false)} footer={null} width={800} style={{ maxWidth: 'calc(100vw - 24px)' }} destroyOnClose>
      <Flex vertical gap={token.margin}>
        <Input.Search allowClear placeholder="Tìm tên hoặc mã..." value={search} onChange={(event) => setSearch(event.target.value)} />
        {query.isError ? <Alert type="error" showIcon message={errorMessage(query.error)} action={<Button icon={<ReloadOutlined />} onClick={() => void query.refetch()}>Thử lại</Button>} /> : <Table<TrashItem>
          rowKey="id" size="small" loading={query.isFetching} dataSource={items} pagination={{ pageSize: 10, showSizeChanger: false }}
          locale={{ emptyText: 'Thùng rác trống' }}
          columns={[
            { title: 'Tên / mã', key: 'name', render: (_, item) => <Flex vertical style={{ minWidth: 0, overflowWrap: 'anywhere' }}><Typography.Text strong>{item.name}</Typography.Text><Typography.Text type="secondary">{item.detail}</Typography.Text></Flex> },
            { title: 'Thao tác', key: 'actions', width: '45%', render: (_, item) => <Flex wrap gap={token.marginXS}>
              <Popconfirm title={`Phục hồi ${item.name}?`} okText="Phục hồi" cancelText="Hủy" onConfirm={() => restore.mutateAsync(item.id)}><Button icon={<UndoOutlined />} loading={restore.isPending && restore.variables === item.id} disabled={restore.isPending || remove.isPending}>Phục hồi</Button></Popconfirm>
              <Popconfirm title={`Xóa vĩnh viễn ${item.name}?`} description="Không thể phục hồi. Chỉ được xóa bản ghi chưa có lịch sử sử dụng." okText="Xóa vĩnh viễn" okButtonProps={{ danger: true }} cancelText="Hủy" onConfirm={() => remove.mutateAsync(item.id)}><Button danger icon={<DeleteOutlined />} loading={remove.isPending && remove.variables === item.id} disabled={restore.isPending || remove.isPending}>Xóa vĩnh viễn</Button></Popconfirm>
            </Flex> },
          ]}
        />}
      </Flex>
    </Modal>
    </ConfigProvider>
  </>;
}
