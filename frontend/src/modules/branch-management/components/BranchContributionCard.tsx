import { TrophyOutlined } from '@ant-design/icons';
import { Card, Col, Row, Skeleton, Typography } from 'antd';
import { formatContributionScore } from '@/shared/utils/formatters';
import type { MonitoringPeriod } from '../api/branchMonitoring.api';
import { useBranchContribution } from '../hooks/useBranchMonitoring';

const PERIODS: Array<{ period: MonitoringPeriod; label: string }> = [
  { period: 'day', label: 'Hôm nay' },
  { period: 'month', label: 'Tháng này' },
  { period: 'year', label: 'Năm nay' },
];

function PeriodScore({ branchId, period, label, date }: { branchId: string; period: MonitoringPeriod; label: string; date: string }) {
  const { data, isLoading, isError } = useBranchContribution(branchId, period, date);
  return (
    <div className="h-full rounded-lg border border-slate-200 p-4">
      <Typography.Text type="secondary">{label}</Typography.Text>
      {isLoading ? (
        <Skeleton active paragraph={false} />
      ) : isError ? (
        <Typography.Paragraph type="danger" className="mb-0!">Không tải được điểm</Typography.Paragraph>
      ) : (
        <>
          <div>
            <Typography.Text strong className="text-2xl!" style={{ color: (data?.score ?? 0) < 0 ? '#dc2626' : undefined }}>
              {formatContributionScore(data?.score)}
            </Typography.Text>
            {data?.score != null && <Typography.Text type="secondary"> điểm</Typography.Text>}
          </div>
          <Typography.Text type="secondary" className="text-xs!">
            {!data?.scorable
              ? 'Toàn hệ thống chưa có lợi nhuận để chấm điểm'
              : `${data.rank ? `Hạng ${data.rank}/${data.branchCount}` : 'Chưa xếp hạng'} · ${data.transactionCount} GD · ${data.memberCount} nhân viên`}
          </Typography.Text>
        </>
      )}
    </div>
  );
}

/**
 * Điểm tỷ lệ đóng góp của 1 chi nhánh theo ngày / tháng / năm của ngày tham chiếu.
 * Chỉ điểm chi nhánh — điểm cá nhân chỉ Admin xem ở Báo Cáo → Điểm đóng góp.
 */
export function BranchContributionCard({ branchId, date }: { branchId: string; date: string }) {
  return (
    <Card
      title={<span><TrophyOutlined /> Điểm tỷ lệ đóng góp</span>}
      extra={<Typography.Text type="secondary">Lợi nhuận chi nhánh ÷ lợi nhuận toàn hệ thống × 100</Typography.Text>}
    >
      <Row gutter={[16, 16]}>
        {PERIODS.map((item) => (
          <Col xs={24} md={8} key={item.period}>
            <PeriodScore branchId={branchId} date={date} {...item} />
          </Col>
        ))}
      </Row>
    </Card>
  );
}
