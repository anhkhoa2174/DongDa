import { Flex, Input, Modal, Table, theme } from 'antd';
import type { TableProps } from 'antd';
import type { ReactNode } from 'react';
import { useState } from 'react';

interface DailySummaryModalProps<T extends object> {
  open: boolean;
  title: string;
  onClose: () => void;
  getSearchText: (record: T) => string;
  tableProps: TableProps<T>;
  extra?: ReactNode;
  onSearchChange?: () => void;
}

export function DailySummaryModal<T extends object>({
  open, title, onClose, getSearchText, tableProps, extra, onSearchChange,
}: DailySummaryModalProps<T>) {
  const { token } = theme.useToken();
  const [keyword, setKeyword] = useState('');
  const search = keyword.trim().toLocaleLowerCase('vi');
  const rows = (tableProps.dataSource ?? []).filter((record) => getSearchText(record).toLocaleLowerCase('vi').includes(search));
  return (
    <Modal
      title={title}
      open={open}
      onCancel={onClose}
      footer={null}
      width="min(1280px, calc(100vw - 32px))"
      styles={{ body: { paddingTop: token.paddingSM } }}
    >
      <Flex vertical gap={token.margin}>
        <Flex wrap align="center" justify="space-between" gap={token.marginSM}>
          <Input.Search
            aria-label="Tìm trong danh sách chi tiết"
            placeholder="Tìm trong danh sách..."
            allowClear
            value={keyword}
            onChange={(event) => { setKeyword(event.target.value); onSearchChange?.(); }}
            style={{ flex: '1 1 240px', minWidth: 0 }}
          />
          {extra}
        </Flex>
        <Table<T>
          {...tableProps}
          dataSource={rows}
          size="small"
          scroll={tableProps.scroll ?? { x: 1050 }}
          pagination={{ defaultPageSize: 10, showSizeChanger: true, showTotal: (total) => `${total} khoản` }}
        />
      </Flex>
    </Modal>
  );
}
