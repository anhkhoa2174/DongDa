import { CopyOutlined } from '@ant-design/icons';
import { App, Button, Input, Modal, Typography } from 'antd';
import type { TextAreaRef } from 'antd/es/input/TextArea';
import { useRef, useState } from 'react';

type TransactionMessageCopyButtonProps = {
  getText: () => string;
  disabled?: boolean;
  description?: string;
  block?: boolean;
};

export function TransactionMessageCopyButton({ getText, disabled, description, block }: TransactionMessageCopyButtonProps) {
  const { message } = App.useApp();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [copying, setCopying] = useState(false);
  const textArea = useRef<TextAreaRef>(null);

  const close = () => {
    setOpen(false);
    setDraft('');
  };

  const copy = async () => {
    setCopying(true);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(draft);
      void message.success('Đã sao chép thông tin. Bạn có thể dán vào tin nhắn để gửi.');
    } catch {
      textArea.current?.focus();
      textArea.current?.resizableTextArea?.textArea?.select();
      void message.warning('Trình duyệt không cho phép sao chép tự động. Hãy sao chép phần nội dung đã chọn.');
    } finally {
      setCopying(false);
    }
  };

  return (
    <>
      <Button
        block={block}
        icon={<CopyOutlined />}
        disabled={disabled}
        onClick={() => {
          setDraft(getText());
          setOpen(true);
        }}
      >
        Form chi dùm
      </Button>
      <Modal
        title="Form chi dùm"
        open={open}
        onCancel={close}
        width={640}
        footer={[
          <Button key="close" onClick={close}>Đóng</Button>,
          <Button key="copy" type="primary" icon={<CopyOutlined />} loading={copying} disabled={!draft.trim()} onClick={() => void copy()}>
            Sao chép
          </Button>,
        ]}
      >
        <Typography.Paragraph type="secondary">
          {description ?? 'Kiểm tra và bổ sung thông tin trước khi sao chép để gửi.'}
          {' '}Thay đổi tại đây chỉ áp dụng cho nội dung tin nhắn, không lưu vào giao dịch.
        </Typography.Paragraph>
        <Input.TextArea
          ref={textArea}
          aria-label="Nội dung thông tin giao dịch để sao chép"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          autoSize={{ minRows: 12, maxRows: 22 }}
        />
      </Modal>
    </>
  );
}
