import { Card, ConfigProvider, Skeleton, theme } from 'antd';
import type { CSSProperties, ReactNode } from 'react';

interface BannerSurfaceProps {
  children: ReactNode;
  className?: string;
  loading?: boolean;
  flush?: boolean;
  embedded?: boolean;
}

export function BannerSurface({ children, className = '', loading = false, flush = false, embedded = false }: BannerSurfaceProps) {
  const { token } = theme.useToken();
  const style: CSSProperties = {
    background: 'rgba(16, 16, 16, 0.96)',
    border: '1px solid rgba(255, 255, 255, 0.16)',
    borderRadius: token.borderRadiusLG,
    boxShadow: `inset 0 1px 0 rgba(255, 255, 255, 0.06), ${token.boxShadowTertiary}`,
    backdropFilter: 'blur(8px)',
    WebkitBackdropFilter: 'blur(8px)',
    color: '#ffffff',
    overflow: 'hidden',
  };
  if (embedded) return <div className={className} style={flush ? { marginInline: -token.paddingLG } : undefined}><Skeleton loading={loading} active>{children}</Skeleton></div>;
  return (
    <ConfigProvider theme={{
      algorithm: theme.darkAlgorithm,
      token: {
        colorPrimary: token.colorPrimary,
        colorLink: token.colorPrimary,
        colorLinkHover: '#ffda66',
        colorLinkActive: token.colorPrimary,
        colorBgContainer: '#1c1c1c',
        colorText: '#ffffff',
        colorTextHeading: '#ffffff',
        colorTextSecondary: 'rgba(255, 255, 255, 0.74)',
        colorBorder: 'rgba(255, 255, 255, 0.22)',
        colorSplit: 'rgba(255, 255, 255, 0.14)',
        colorFillSecondary: 'rgba(255, 255, 255, 0.08)',
        colorFillTertiary: 'rgba(255, 255, 255, 0.04)',
      },
      components: {
        Button: { primaryColor: '#111111' },
        Card: { headerBg: 'transparent' },
        Segmented: {
          trackBg: 'rgba(255, 255, 255, 0.08)',
          itemColor: 'rgba(255, 255, 255, 0.8)',
          itemHoverBg: 'rgba(255, 255, 255, 0.12)',
          itemHoverColor: '#ffffff',
          itemSelectedBg: token.colorPrimary,
          itemSelectedColor: '#111111',
          trackPadding: 4,
        },
      },
    }}>
      <Card className={`system-banner ${className}`.trim()} loading={loading} style={style} styles={{ body: { padding: flush ? 0 : token.paddingLG } }}>
        {children}
      </Card>
    </ConfigProvider>
  );
}
