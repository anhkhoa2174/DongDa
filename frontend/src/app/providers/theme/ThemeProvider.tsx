import { ConfigProvider, theme } from 'antd';
import viVN from 'antd/locale/vi_VN';
import type { PropsWithChildren } from 'react';
import type { CSSProperties } from 'react';

function SurfaceTokens({ children }: PropsWithChildren) {
  const { token } = theme.useToken();
  const variables = {
    '--surface-page': token.colorBgLayout,
    '--surface-container': token.colorBgContainer,
    '--surface-subtle': token.colorFillAlter,
    '--surface-border': token.colorBorderSecondary,
    '--surface-radius': `${token.borderRadiusLG}px`,
    '--surface-shadow': token.boxShadowTertiary,
    '--surface-padding': `${token.paddingLG}px`,
    '--surface-gap': `${token.marginLG}px`,
    '--brand-accent': token.colorPrimary,
  } as CSSProperties;
  return <div className="design-system" style={variables}>{children}</div>;
}

export function ThemeProvider({ children }: PropsWithChildren) {
  return (
    <ConfigProvider
      locale={viVN}
      theme={{
        algorithm: theme.defaultAlgorithm,
        token: {
          colorPrimary: '#f5b301',
          colorInfo: '#111827',
          colorText: '#111827',
          colorBgLayout: '#f5f6f8',
          colorBgContainer: '#ffffff',
          colorBorder: '#dfe2e7',
          colorBorderSecondary: '#e7e9ed',
          colorFillSecondary: '#f1f3f5',
          colorFillAlter: '#f8f9fb',
          borderRadius: 8,
          borderRadiusLG: 8,
          paddingLG: 20,
          marginLG: 20,
          fontSizeHeading1: 24,
          fontSizeHeading2: 22,
          fontSizeHeading3: 20,
          fontSizeHeading4: 18,
          fontSizeHeading5: 16,
          boxShadowTertiary: '0 2px 8px rgba(0, 0, 0, 0.045)',
          fontFamily:
            'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        },
        components: {
          Button: {
            primaryColor: '#111827',
            borderRadius: 8,
            controlHeight: 38,
            controlHeightLG: 44,
          },
          Card: {
            borderRadiusLG: 8,
            headerBg: '#ffffff',
            colorBorderSecondary: '#e5e7eb',
            bodyPadding: 20,
            headerHeight: 48,
          },
          Form: {
            labelColor: '#374151',
            labelFontSize: 13,
            itemMarginBottom: 16,
            verticalLabelPadding: '0 0 5px',
          },
          Input: {
            borderRadius: 8,
          },
          InputNumber: {
            borderRadius: 8,
          },
          Layout: {
            bodyBg: '#f5f6f8',
            headerBg: '#ffffff',
            siderBg: '#0b0b0b',
          },
          Menu: {
            darkItemBg: '#0b0b0b',
            darkSubMenuItemBg: '#171717',
            darkItemColor: '#f5b301',
            darkItemHoverColor: '#f5b301',
            darkItemSelectedBg: '#f5b301',
            darkItemSelectedColor: '#111827',
          },
          Select: {
            borderRadius: 8,
          },
          Table: {
            headerBg: '#fafafa',
            headerColor: '#374151',
            rowHoverBg: '#fff8db',
            cellPaddingBlock: 11,
            cellPaddingInline: 12,
            cellPaddingBlockSM: 8,
            cellPaddingInlineSM: 10,
          },
        },
      }}
    >
      <SurfaceTokens>{children}</SurfaceTokens>
    </ConfigProvider>
  );
}
