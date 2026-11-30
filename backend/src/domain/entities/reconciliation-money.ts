export class ReconciliationMoneyError extends Error {
  constructor() {
    super('Số tiền đối chiếu phải hợp lệ, tối đa 2 chữ số thập phân và nằm trong phạm vi an toàn.');
  }
}

const MAX_MINOR = BigInt(Number.MAX_SAFE_INTEGER);

export function moneyToMinor(value: number | string): bigint {
  if (typeof value === 'number' && !Number.isFinite(value)) throw new ReconciliationMoneyError();
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(value));
  if (!match) throw new ReconciliationMoneyError();
  const minor = (BigInt(match[2]) * 100n + BigInt((match[3] ?? '').padEnd(2, '0'))) * (match[1] ? -1n : 1n);
  if (minor > MAX_MINOR || minor < -MAX_MINOR) throw new ReconciliationMoneyError();
  return minor;
}

export function formatMinor(minor: bigint): string {
  const absolute = minor < 0n ? -minor : minor;
  return `${minor < 0n ? '-' : ''}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`;
}

export function moneyFromMinor(minor: bigint): number {
  const value = Number(formatMinor(minor));
  if (moneyToMinor(value) !== minor) throw new ReconciliationMoneyError();
  return value;
}

export function equalMoney(left: number | string, right: number | string): boolean {
  return moneyToMinor(left) === moneyToMinor(right);
}

export function sumMoney(values: Array<number | string>): number {
  return moneyFromMinor(values.reduce<bigint>((sum, value) => sum + moneyToMinor(value), 0n));
}
