// Domain Service: Tính lợi nhuận từng giao dịch (Báo cáo lợi nhuận)
// Layer: Domain — thuần, không phụ thuộc framework
//
// Quy tắc (anh Kiển chốt): Lợi nhuận = tiền về (quy đổi ra VND tại thời điểm đổi) − tiền đưa cho khách (VND).
//
//   - Tiền về là VND (WU/MG trả VND, khách nhận VND) → lãi chốt ngay: tiền về − tiền đưa khách.
//   - Tiền về là ngoại tệ (WU/MG trả USD, mua ngoại tệ của khách) → tạo 1 "lô" ngoại tệ, giá vốn = tiền
//     đã đưa khách. Lô chốt lãi khi Quỹ Chung bán (giá QC bán), khớp FIFO toàn công ty; QC bán vượt số
//     đang có thì phần vượt khớp tiếp với lô nhập sau. Phần chưa đổi tạm tính: USD theo giá paid mua,
//     ngoại tệ khác theo giá mua hệ thống.
//   - Bán ngoại tệ tại quầy / WU-MG paid VND chi USD: chốt lãi ngay trên chính GD bán.
//       USD: lãi = số lượng × (giá bán − giá paid mua lúc bán); lô USD được tính là đã đổi ở giá paid mua.
//       Ngoại tệ khác: lãi = số lượng × (giá bán − giá QC bán trong ngày); QC chưa bán → tạm tính.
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
  proceedsVnd: number; // VND thu được từ phần đã đổi (gồm cả phần đổi theo giá tạm tính)
  estimatedQty: number; // phần đã đổi nhưng giá đổi chỉ là tạm tính (chưa có giá Quỹ Chung bán)
  estimatedProceedsVnd: number;
  unknownQty: number; // phần đã đổi chưa có tỷ giá nào để tạm tính
}

// Cách định giá 1 lần đổi ngoại tệ ra VND.
//   REALIZED: giá chốt (Quỹ Chung bán, giá paid mua khi bán USD tại quầy) · ESTIMATED: giá tạm tính
//   UNKNOWN: chưa có tỷ giá để tạm tính
export type ConversionPricing = 'REALIZED' | 'ESTIMATED' | 'UNKNOWN';

interface PendingSell { qty: number; unitProceeds: number }

// Kho lô ngoại tệ, khớp FIFO theo từng loại tiền.
export class FifoLotPool {
  private readonly queues = new Map<string, LotState[]>();
  private readonly bySource = new Map<string, LotState>();
  // Quỹ Chung bán nhiều hơn số đang có → phần vượt chờ khớp với lô nhập sau (tính tiếp qua ngày sau).
  private readonly carried = new Map<string, PendingSell[]>();

  addLot(sourceId: string, currency: string, qty: number, costVnd: number) {
    if (!(qty > EPS)) return;
    const lot: LotState = {
      sourceId, currency, qty, costVnd, remainingQty: qty, convertedQty: 0, proceedsVnd: 0,
      estimatedQty: 0, estimatedProceedsVnd: 0, unknownQty: 0,
    };
    this.bySource.set(sourceId, lot);
    const queue = this.queues.get(currency) ?? [];
    queue.push(lot);
    this.queues.set(currency, queue);

    const pending = this.carried.get(currency) ?? [];
    while (pending.length && lot.remainingQty > EPS) {
      const sell = pending[0];
      const take = Math.min(sell.qty, lot.remainingQty);
      this.take(lot, take, take * sell.unitProceeds, 'REALIZED');
      sell.qty -= take;
      if (sell.qty <= EPS) pending.shift();
    }
    if (lot.remainingQty <= EPS) queue.splice(queue.indexOf(lot), 1);
  }

  // Đổi `qty` ngoại tệ lấy `proceedsVnd`. Trả về số lượng không khớp được lô nào.
  // carryOver: phần không khớp được giữ lại để khớp với lô nhập sau (Quỹ Chung bán vượt số thu về).
  convert(
    currency: string,
    qty: number,
    proceedsVnd: number,
    opts: { pricing?: ConversionPricing; carryOver?: boolean } = {},
  ): number {
    if (!(qty > EPS)) return 0;
    const pricing = opts.pricing ?? 'REALIZED';
    const unitProceeds = proceedsVnd / qty;
    const queue = this.queues.get(currency) ?? [];
    let left = qty;
    while (left > EPS && queue.length) {
      const lot = queue[0];
      const take = Math.min(left, lot.remainingQty);
      this.take(lot, take, take * unitProceeds, pricing);
      left -= take;
      if (lot.remainingQty <= EPS) queue.shift();
    }
    if (left <= EPS) return 0;
    if (opts.carryOver) {
      const pending = this.carried.get(currency) ?? [];
      pending.push({ qty: left, unitProceeds });
      this.carried.set(currency, pending);
    }
    return left;
  }

  lot(sourceId: string): LotState | undefined {
    return this.bySource.get(sourceId);
  }

  private take(lot: LotState, qty: number, proceedsVnd: number, pricing: ConversionPricing) {
    lot.remainingQty -= qty;
    if (lot.remainingQty <= EPS) lot.remainingQty = 0;
    lot.convertedQty += qty;
    if (pricing === 'UNKNOWN') {
      lot.unknownQty += qty;
      return;
    }
    lot.proceedsVnd += proceedsVnd;
    if (pricing === 'ESTIMATED') {
      lot.estimatedQty += qty;
      lot.estimatedProceedsVnd += proceedsVnd;
    }
  }
}

export interface LotProfit {
  realizedVnd: number; // lãi phần đã chốt
  estimatedVnd: number | null; // lãi tạm tính (chưa đổi + đổi theo giá tạm tính); null = thiếu tỷ giá
  pendingQty: number; // chưa đổi
  realizedQty: number; // đã chốt theo giá chốt
}

export function lotProfit(lot: LotState, currentRate: number | null): LotProfit {
  const unitCost = lot.qty > 0 ? lot.costVnd / lot.qty : 0;
  const realizedQty = lot.convertedQty - lot.estimatedQty - lot.unknownQty;
  const realizedVnd = Math.round(lot.proceedsVnd - lot.estimatedProceedsVnd - realizedQty * unitCost);
  const pendingQty = lot.remainingQty;
  const hasUnknown = lot.unknownQty > EPS || (pendingQty > EPS && currentRate == null);
  const estimatedVnd = hasUnknown
    ? null
    : Math.round(
      lot.estimatedProceedsVnd - lot.estimatedQty * unitCost
      + (pendingQty > EPS ? pendingQty * (currentRate as number) - pendingQty * unitCost : 0),
    );
  return { realizedVnd, estimatedVnd, pendingQty: pendingQty > EPS ? pendingQty : 0, realizedQty };
}

export function domesticTransferProfitVnd(fee: number): number {
  return Math.round(fee);
}
