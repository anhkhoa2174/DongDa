// Domain Service: Tính lợi nhuận từng giao dịch (Báo cáo lợi nhuận)
// Layer: Domain — thuần, không phụ thuộc framework
//
// Quy tắc (anh Kiển chốt): Lợi nhuận = tiền về (quy đổi ra VND tại thời điểm đổi) − tiền đưa cho khách (VND).
//
//   - Tiền về là VND (WU/MG trả VND, khách nhận VND) → lãi chốt ngay: tiền về − tiền đưa khách.
//   - Tiền về là ngoại tệ (WU/MG trả USD, mua ngoại tệ của khách) → tạo 1 "lô" ngoại tệ, giá vốn = tiền
//     đã đưa khách. Lãi chỉ chốt khi lô đó được đổi ra VND (bán ngoại tệ tại quầy, quy đổi Quỹ Chung,
//     hoặc chi USD cho khách WU/MG trả VND). Ngoại tệ lẫn chung nên khớp lô theo FIFO toàn công ty;
//     lãi ghi về GD nguồn của lô. Phần chưa đổi tạm tính theo tỷ giá mua niêm yết hiện hành.
//   - Chuyển tiền nội địa: lãi = phí chuyển.

export type ProfitTxType = 'WU' | 'MG' | 'FX_BUY' | 'FX_SELL' | 'DOMESTIC_TRANSFER' | 'FUND_FX_BUY';

export const PROFIT_TX_TYPE_LABELS: Record<ProfitTxType, string> = {
  WU: 'Western Union',
  MG: 'MoneyGram',
  FX_BUY: 'Mua ngoại tệ',
  FX_SELL: 'Bán ngoại tệ',
  DOMESTIC_TRANSFER: 'Chuyển tiền nội địa',
  FUND_FX_BUY: 'Quỹ Chung mua ngoại tệ',
};

const EPS = 1e-6;

// Dòng tiền của 1 GD WU/MG nhìn từ phía công ty.
export type ProviderFlow =
  | { kind: 'IMMEDIATE'; profitVnd: number } // tiền về VND, đưa khách VND
  | { kind: 'LOT'; qty: number; costVnd: number } // tiền về USD, chờ đổi
  | { kind: 'CONVERSION'; qty: number; proceedsVnd: number }; // tiền về VND, đưa khách USD lấy từ quỹ

export function providerFlow(input: {
  paidCurrency: 'USD' | 'VND';
  usdAmount: number; // số USD WU/MG trả lại
  vndAmount: number; // số VND WU/MG trả lại
  receivedUsd: number; // USD đưa khách
  receivedVnd: number; // VND đưa khách
}): ProviderFlow {
  if (input.paidCurrency === 'USD') {
    // USD đưa khách là tiền đi thẳng (về USD, đưa USD) — chỉ phần USD còn lại mới phải đổi.
    const qty = Math.round((input.usdAmount - input.receivedUsd) * 100) / 100;
    if (qty <= EPS) return { kind: 'IMMEDIATE', profitVnd: -Math.round(input.receivedVnd) };
    return { kind: 'LOT', qty, costVnd: input.receivedVnd };
  }
  if (input.receivedUsd > EPS) {
    return { kind: 'CONVERSION', qty: input.receivedUsd, proceedsVnd: input.vndAmount - input.receivedVnd };
  }
  return { kind: 'IMMEDIATE', profitVnd: Math.round(input.vndAmount - input.receivedVnd) };
}

export interface LotState {
  sourceId: string;
  currency: string;
  qty: number;
  costVnd: number;
  remainingQty: number;
  convertedQty: number;
  proceedsVnd: number; // VND thu được từ phần đã đổi
}

// Kho lô ngoại tệ, khớp FIFO theo từng loại tiền.
export class FifoLotPool {
  private readonly queues = new Map<string, LotState[]>();
  private readonly bySource = new Map<string, LotState>();

  addLot(sourceId: string, currency: string, qty: number, costVnd: number) {
    if (!(qty > EPS)) return;
    const lot: LotState = { sourceId, currency, qty, costVnd, remainingQty: qty, convertedQty: 0, proceedsVnd: 0 };
    this.bySource.set(sourceId, lot);
    const queue = this.queues.get(currency) ?? [];
    queue.push(lot);
    this.queues.set(currency, queue);
  }

  // Đổi `qty` ngoại tệ lấy `proceedsVnd`. Trả về số lượng không khớp được lô nào (tồn đầu kỳ không rõ giá vốn).
  convert(currency: string, qty: number, proceedsVnd: number): number {
    if (!(qty > EPS)) return 0;
    const unitProceeds = proceedsVnd / qty;
    const queue = this.queues.get(currency) ?? [];
    let left = qty;
    while (left > EPS && queue.length) {
      const lot = queue[0];
      const take = Math.min(left, lot.remainingQty);
      lot.remainingQty -= take;
      lot.convertedQty += take;
      lot.proceedsVnd += take * unitProceeds;
      left -= take;
      if (lot.remainingQty <= EPS) {
        lot.remainingQty = 0;
        queue.shift();
      }
    }
    return left > EPS ? left : 0;
  }

  lot(sourceId: string): LotState | undefined {
    return this.bySource.get(sourceId);
  }
}

export interface LotProfit {
  realizedVnd: number; // lãi phần đã đổi
  estimatedVnd: number | null; // lãi tạm tính phần chưa đổi (null = không có tỷ giá để tạm tính)
  pendingQty: number;
}

export function lotProfit(lot: LotState, currentRate: number | null): LotProfit {
  const convertedCost = lot.qty > 0 ? (lot.costVnd * lot.convertedQty) / lot.qty : 0;
  const realizedVnd = Math.round(lot.proceedsVnd - convertedCost);
  const pendingQty = lot.remainingQty;
  if (pendingQty <= EPS) return { realizedVnd, estimatedVnd: 0, pendingQty: 0 };
  const pendingCost = lot.costVnd - convertedCost;
  return {
    realizedVnd,
    estimatedVnd: currentRate == null ? null : Math.round(pendingQty * currentRate - pendingCost),
    pendingQty,
  };
}

export function domesticTransferProfitVnd(fee: number): number {
  return Math.round(fee);
}
