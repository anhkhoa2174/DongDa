import { Card, theme } from 'antd';
import type { CardProps } from 'antd';

type SectionContainerProps = CardProps & { tone?: 'default' | 'subtle' };

export function SectionContainer({ style, styles, tone = 'default', ...props }: SectionContainerProps) {
  const { token } = theme.useToken();
  return <Card
    {...props}
    style={{
      background: tone === 'subtle' ? token.colorFillAlter : token.colorBgContainer,
      borderColor: token.colorBorderSecondary,
      borderRadius: token.borderRadiusLG,
      boxShadow: token.boxShadowTertiary,
      minWidth: 0,
      ...style,
    }}
    styles={{ body: { padding: props.size === 'small' ? token.paddingSM : token.paddingLG }, ...styles }}
  />;
}
