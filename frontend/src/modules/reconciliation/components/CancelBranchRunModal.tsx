import { Alert, Form, Input, Modal, Typography } from 'antd';
import type { ReconRunDto } from '../api/reconciliation.api';

interface Props {
  run: ReconRunDto;
  pending: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}

export function CancelBranchRunModal({ run, pending, onClose, onConfirm }: Props) {
  const [form] = Form.useForm<{ reason: string }>();
  return (
    <Modal
      open
      title="Hủy bản chi nhánh và đối chiếu lại"
      onCancel={onClose}
      closable={!pending}
      maskClosable={!pending}
      keyboard={!pending}
      confirmLoading={pending}
      okText="Hủy bản đối chiếu"
      cancelText="Quay lại"
      cancelButtonProps={{ disabled: pending }}
      okButtonProps={{ danger: true }}
      onOk={() => form.submit()}
      width={560}
      style={{ maxWidth: 'calc(100vw - 24px)' }}
    >
      <Typography.Paragraph strong>{run.runNo} · {run.branchCode} · {run.currencyCode}</Typography.Paragraph>
      <Alert
        type="warning"
        showIcon
        message="Bản này sẽ rời hàng chờ Final và được giữ trong lịch sử."
        description="Không hủy giao dịch, không thay đổi quỹ hay công nợ. Chi nhánh cần rà lại Journal và gửi bản đối chiếu mới."
      />
      <Form form={form} layout="vertical" onFinish={({ reason }) => onConfirm(reason.trim())} style={{ marginTop: 16 }} disabled={pending}>
        <Form.Item name="reason" label="Lý do hủy" rules={[{ required: true, whitespace: true, message: 'Nhập lý do hủy' }, { max: 500 }]}>
          <Input.TextArea rows={3} maxLength={500} showCount autoFocus />
        </Form.Item>
      </Form>
    </Modal>
  );
}
