import { ArrowRightOutlined, CalendarOutlined } from '@ant-design/icons';
import { Card, Flex, Typography, theme } from 'antd';
import type { ReactNode } from 'react';

interface DailySummaryCardProps {
  date: string;
  count: number;
  countLabel?: string;
  metrics: { label: string; value: ReactNode }[];
  status?: ReactNode;
  onClick: () => void;
}

export function DailySummaryCard({ date, count, countLabel = 'khoản', metrics, status, onClick }: DailySummaryCardProps) {
  const { token } = theme.useToken();
  return (
    <Card
      hoverable
      role="button"
      tabIndex={0}
      aria-label={`Xem chi tiết ngày ${date}, ${count} ${countLabel}`}
      onClick={onClick}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget && ['Enter', ' '].includes(event.key)) {
          event.preventDefault();
          onClick();
        }
      }}
      style={{
        background: token.colorBgContainer,
        borderColor: token.colorBorderSecondary,
        borderRadius: token.borderRadiusLG,
        boxShadow: token.boxShadowTertiary,
      }}
      styles={{ body: { padding: token.padding } }}
    >
      <Flex wrap align="center" gap={token.marginLG}>
        <Flex vertical gap={token.marginXXS} style={{ flex: '0 1 170px' }}>
          <Typography.Text strong><CalendarOutlined /> {date}</Typography.Text>
          <Typography.Text type="secondary">{count} {countLabel}</Typography.Text>
        </Flex>
        {metrics.map((metric) => (
          <Flex key={metric.label} vertical gap={token.marginXXS} style={{ flex: '1 1 140px', minWidth: 0 }}>
            <Typography.Text type="secondary">{metric.label}</Typography.Text>
            <Flex vertical style={{ fontWeight: token.fontWeightStrong, overflowWrap: 'anywhere' }}>{metric.value}</Flex>
          </Flex>
        ))}
        {status && <Flex wrap gap={token.marginXXS} style={{ flex: '1 1 200px' }}>{status}</Flex>}
        <ArrowRightOutlined aria-hidden style={{ color: token.colorTextSecondary }} />
      </Flex>
    </Card>
  );
}
