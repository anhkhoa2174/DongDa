// Dựng nội dung Excel/PDF cho Báo cáo lợi nhuận từ kết quả GetProfitReportUseCase.
// Layer: Application (thuần)

import type { ReportModel } from './report-model';
import type { ProfitReport, ProfitRow, ProfitStatus } from './get-profit-report.use-case';
import { PROFIT_TX_TYPE_LABELS, type ProfitTxType } from '../../../domain/services/profit';

const TYPES = Object.keys(PROFIT_TX_TYPE_LABELS) as ProfitTxType[];
const STATUS_LABELS: Record<ProfitStatus, string> = {
  DONE: 'Đã chốt',
  PARTIAL: 'Đổi một phần (còn tạm tính)',
  PENDING: 'Chờ đổi (tạm tính)',
  CONVERSION: 'Lần đổi ra VND',
};

const rowCells = (r: ProfitRow, i: number): (string | number)[] => [
  i + 1, r.businessDate, r.branchCode, r.typeLabel, r.transactionNo, r.reference,
  r.customerName ?? '', r.volume, r.valueVnd, r.profitVnd ?? 'Chưa tạm tính được', STATUS_LABELS[r.status], r.basis,
];
const ROW_HEADER = ['STT', 'Ngày', 'Chi nhánh', 'Loại GD', 'Số GD', 'MTCN / Ref / Tiền', 'Khách hàng', 'Số lượng', 'Tiền đưa khách / giá trị (VND)', 'Lợi nhuận (VND)', 'Trạng thái', 'Cách tính'];

export function buildProfitReportModel(report: ProfitReport, branchLabel: string, generatedAt: string): ReportModel {
  const t = report.totals;
  return {
    title: 'Báo cáo lợi nhuận',
    sheets: [
      {
        name: 'Tổng quan',
        aoa: [
          ['Báo cáo lợi nhuận'],
          ['Chi nhánh', branchLabel],
          ['Từ ngày', report.dateFrom],
          ['Đến ngày', report.dateTo],
          ['Thời điểm xuất', generatedAt],
          [],
          ['Tổng lợi nhuận (VND)', t.profitVnd],
          ['  trong đó tạm tính (ngoại tệ chưa đổi)', t.estimatedVnd],
          ['Số giao dịch', t.count],
          ['Số GD lỗ', t.lossCount],
          ['Tổng lỗ (VND)', t.lossVnd],
          ['GD còn ngoại tệ chờ đổi', t.pendingCount],
          ['GD chưa tạm tính được (thiếu tỷ giá)', t.unknownCount],
          [],
          ['Cách tính', 'Lợi nhuận = tiền về (quy ra VND tại thời điểm đổi) − tiền đưa cho khách (VND)'],
          ['WU/MG trả VND', 'Tiền về VND − VND đưa khách (gồm khấu trừ), chốt ngay'],
          ['WU/MG trả USD, mua ngoại tệ', 'Nhập lô ngoại tệ, giá vốn = tiền đưa khách; chốt lãi khi đổi ra VND (bán tại quầy / quy đổi Quỹ Chung), khớp FIFO toàn công ty; phần chưa đổi tạm tính theo tỷ giá mua niêm yết hiện hành'],
          ['Bán ngoại tệ / quy đổi', 'Là lần đổi ra VND — lãi ghi về GD đã nhập ngoại tệ'],
          ['Chuyển tiền nội địa', 'Phí chuyển'],
        ],
      },
      {
        name: 'Theo chi nhánh',
        aoa: [
          ['Chi nhánh', 'Tên', 'Số GD', ...TYPES.map((type) => PROFIT_TX_TYPE_LABELS[type]), 'Tổng lợi nhuận', 'Số GD lỗ', 'Tổng lỗ'],
          ...report.byBranch.map((b) => [
            b.branchCode, b.branchName, b.count, ...TYPES.map((type) => b.byType[type]), b.profitVnd, b.lossCount, b.lossVnd,
          ]),
        ],
      },
      {
        name: 'Theo loại GD',
        aoa: [
          ['Loại GD', 'Số GD', 'Giá trị (VND)', 'Lợi nhuận (VND)', 'Trong đó tạm tính', 'Số GD lỗ', 'Tổng lỗ'],
          ...report.byType.map((g) => [g.label, g.count, g.valueVnd, g.profitVnd, g.estimatedVnd, g.lossCount, g.lossVnd]),
        ],
      },
      {
        name: 'Theo ngày',
        aoa: [
          ['Ngày', 'Số GD', 'Lợi nhuận (VND)', 'Số GD lỗ', 'Tổng lỗ'],
          ...report.byDay.map((d) => [d.date, d.count, d.profitVnd, d.lossCount, d.lossVnd]),
        ],
      },
      { name: 'Giao dịch lỗ', aoa: [ROW_HEADER, ...report.losses.map(rowCells)] },
      { name: 'Chi tiết giao dịch', aoa: [ROW_HEADER, ...report.rows.map(rowCells)] },
    ],
  };
}
