import { domesticTransferProfitVnd, FifoLotPool, lotProfit, providerFlow } from './profit';

describe('providerFlow — WU/MG', () => {
  it('trả VND, khách nhận VND: lãi chốt ngay = tiền về − tiền đưa khách (khấu trừ)', () => {
    expect(providerFlow({ paidCurrency: 'VND', usdAmount: 1_000, vndAmount: 25_300_000, receivedUsd: 0, receivedVnd: 25_290_000 }))
      .toEqual({ kind: 'IMMEDIATE', profitVnd: 10_000 });
  });

  it('trả USD, khách nhận VND: nhập lô USD, giá vốn = VND đưa khách', () => {
    expect(providerFlow({ paidCurrency: 'USD', usdAmount: 1_000, vndAmount: 25_300_000, receivedUsd: 0, receivedVnd: 25_250_000 }))
      .toEqual({ kind: 'LOT', qty: 1_000, costVnd: 25_250_000 });
  });

  it('trả USD, khách nhận USD + cent lẻ VND: chỉ phần cent là lô', () => {
    expect(providerFlow({ paidCurrency: 'USD', usdAmount: 100.5, vndAmount: 0, receivedUsd: 100, receivedVnd: 12_750 }))
      .toEqual({ kind: 'LOT', qty: 0.5, costVnd: 12_750 });
  });

  it('trả USD, khách nhận đủ USD: lãi 0', () => {
    expect(providerFlow({ paidCurrency: 'USD', usdAmount: 500, vndAmount: 0, receivedUsd: 500, receivedVnd: 0 }))
      .toEqual({ kind: 'IMMEDIATE', profitVnd: -0 });
  });

  it('trả VND, khách nhận USD: là một lần đổi USD trong quỹ ra VND', () => {
    expect(providerFlow({ paidCurrency: 'VND', usdAmount: 0, vndAmount: 5_100_000, receivedUsd: 200, receivedVnd: 50_000 }))
      .toEqual({ kind: 'CONVERSION', qty: 200, proceedsVnd: 5_050_000 });
  });
});

describe('FifoLotPool + lotProfit', () => {
  it('khớp FIFO, lãi chốt theo tỷ giá lúc đổi, phần chưa đổi tạm tính', () => {
    const pool = new FifoLotPool();
    pool.addLot('wu1', 'USD', 1_000, 25_250_000); // giá vốn 25,250
    pool.addLot('wu2', 'USD', 1_000, 25_200_000); // giá vốn 25,200
    expect(pool.convert('USD', 1_500, 1_500 * 25_400)).toBe(0);

    expect(lotProfit(pool.lot('wu1')!, 25_300)).toEqual({ realizedVnd: 150_000, estimatedVnd: 0, pendingQty: 0, realizedQty: 1_000 });
    // wu2: đổi 500 giá 25,400 (+100,000), còn 500 tạm tính 25,300 (+50,000)
    expect(lotProfit(pool.lot('wu2')!, 25_300)).toEqual({ realizedVnd: 100_000, estimatedVnd: 50_000, pendingQty: 500, realizedQty: 500 });
  });

  it('đổi giá thấp hơn giá vốn → lỗ', () => {
    const pool = new FifoLotPool();
    pool.addLot('fx1', 'EUR', 100, 2_800_000);
    pool.convert('EUR', 100, 2_750_000);
    expect(lotProfit(pool.lot('fx1')!, null).realizedVnd).toBe(-50_000);
  });

  it('đổi vượt số lô → phần dư không rõ giá vốn; chưa có tỷ giá thì không tạm tính', () => {
    const pool = new FifoLotPool();
    expect(pool.convert('USD', 10, 254_000)).toBe(10);
    pool.addLot('x', 'USD', 10, 252_000);
    expect(lotProfit(pool.lot('x')!, null)).toEqual({ realizedVnd: 0, estimatedVnd: null, pendingQty: 10, realizedQty: 0 });
  });

  it('loại tiền tách riêng', () => {
    const pool = new FifoLotPool();
    pool.addLot('usd', 'USD', 10, 250_000);
    expect(pool.convert('EUR', 10, 270_000)).toBe(10);
    expect(pool.lot('usd')!.remainingQty).toBe(10);
  });
});

describe('chuyển tiền', () => {
  it('lãi = phí', () => expect(domesticTransferProfitVnd(22_000)).toBe(22_000));
});
