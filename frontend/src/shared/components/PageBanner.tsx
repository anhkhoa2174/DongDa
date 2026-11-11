import { Flex, Typography, theme } from 'antd';
import type { ReactNode } from 'react';
import { BannerSurface } from './BannerSurface';

interface PageBannerProps {
  title: string;
  description?: string;
  extra?: ReactNode;
  children?: ReactNode;
}

export function PageBanner({ title, description, extra, children }: PageBannerProps) {
  const { token } = theme.useToken();
  return (
    <BannerSurface>
      <Flex wrap align="center" justify="space-between" gap={token.marginSM} style={{ minHeight: 48 }}>
        <Flex vertical gap={token.marginXS} style={{ flex: '1 1 280px', minWidth: 0, borderInlineStart: `3px solid ${token.colorPrimary}`, paddingInlineStart: token.padding }}>
          <Typography.Title level={1} style={{ margin: 0, fontSize: token.fontSizeHeading1, lineHeight: 1.35, overflowWrap: 'anywhere' }}>{title}</Typography.Title>
          {description && <Typography.Text type="secondary" style={{ maxWidth: 850, fontSize: token.fontSizeSM }}>{description}</Typography.Text>}
        </Flex>
        {extra && <Flex wrap gap={token.marginXS} style={{ maxWidth: '100%', minWidth: 0 }}>{extra}</Flex>}
      </Flex>
      {children && <div style={{ marginTop: token.margin, paddingTop: token.padding, borderTop: '1px solid rgba(255, 255, 255, 0.14)' }}>{children}</div>}
    </BannerSurface>
  );
}
