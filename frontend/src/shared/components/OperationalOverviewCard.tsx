import { Flex, Skeleton, Typography, theme } from 'antd';
import type { ReactNode } from 'react';
import { BannerSurface } from './BannerSurface';

export type OperationalOverviewMetric = {
  label: string;
  value: string;
  note?: string;
  icon?: ReactNode;
};

type OperationalOverviewCardProps = {
  eyebrow: string;
  title: ReactNode;
  icon: ReactNode;
  meta?: ReactNode;
  aside?: ReactNode;
  metrics: OperationalOverviewMetric[];
  iconTone?: 'brand' | 'success';
  loading?: boolean;
  className?: string;
  embedded?: boolean;
  showHeader?: boolean;
};

export function OperationalOverviewCard({
  eyebrow,
  title,
  icon,
  meta,
  aside,
  metrics,
  loading = false,
  className = '',
  embedded = false,
  showHeader = true,
}: OperationalOverviewCardProps) {
  const { token } = theme.useToken();
  const content = (
    <>
      {showHeader && <Flex wrap align="center" justify="space-between" gap={token.marginSM} style={{ padding: embedded ? `0 0 ${token.paddingSM}px` : token.paddingLG }}>
        <Flex align="center" gap={token.marginSM} style={{ flex: '1 1 280px', minWidth: 0 }}>
          <span className="banner-icon">{icon}</span>
          <Flex vertical gap={token.marginXXS} style={{ minWidth: 0 }}>
            {!embedded && <Typography.Text type="secondary" style={{ fontSize: token.fontSizeSM }}>{eyebrow}</Typography.Text>}
            <Typography.Title level={2} style={{ margin: 0, fontSize: token.fontSizeHeading3, overflowWrap: 'anywhere' }}>{title}</Typography.Title>
            {meta && <Flex vertical className="banner-meta">{meta}</Flex>}
          </Flex>
        </Flex>
        {aside && <Flex wrap gap={token.marginXS} style={{ maxWidth: '100%', minWidth: 0 }}>{aside}</Flex>}
      </Flex>}

      <Flex wrap className="banner-metrics" style={embedded ? { marginInline: -token.paddingLG, ...(!showHeader ? { borderTop: 0 } : {}) } : undefined}>
        {metrics.map((metric) => (
          <Flex key={metric.label} align="center" gap={token.marginSM} className="banner-metric">
            {metric.icon && <span className="banner-icon banner-icon--small">{metric.icon}</span>}
            <Flex vertical gap={token.marginXXS} style={{ minWidth: 0 }}>
              <Typography.Text type="secondary" style={{ fontSize: token.fontSizeSM }}>{metric.label}</Typography.Text>
              <Typography.Text strong style={{ color: token.colorPrimary, fontSize: token.fontSizeHeading4, overflowWrap: 'anywhere' }}>{metric.value}</Typography.Text>
              {metric.note && <Typography.Text type="secondary" style={{ fontSize: token.fontSizeSM }}>{metric.note}</Typography.Text>}
            </Flex>
          </Flex>
        ))}
      </Flex>
    </>
  );
  return embedded
    ? <Skeleton loading={loading} active>{content}</Skeleton>
    : <BannerSurface loading={loading} className={className} flush>{content}</BannerSurface>;
}
