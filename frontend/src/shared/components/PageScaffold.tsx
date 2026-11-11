import { Empty, Flex, theme } from 'antd';
import type { ReactNode } from 'react';
import { usePageTitle } from '@/shared/hooks/usePageTitle';
import { PageBanner } from './PageBanner';
import { SectionContainer } from './SectionContainer';

type PageScaffoldProps = {
  title: string;
  description: string;
  moduleName: string;
  children?: ReactNode;
  extra?: ReactNode;
  bannerContent?: ReactNode;
};

export function PageScaffold({ title, description, moduleName, children, extra, bannerContent }: PageScaffoldProps) {
  usePageTitle(title);
  const { token } = theme.useToken();

  return (
    <Flex vertical gap={token.marginLG} className="page-scaffold" data-module={moduleName}>
      <PageBanner title={title} description={description} extra={extra}>{bannerContent}</PageBanner>
      {children ?? (
        <SectionContainer><Empty description="Chưa có nội dung" /></SectionContainer>
      )}
    </Flex>
  );
}
