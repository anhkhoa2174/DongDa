import { bankHistoryDirection, fundHistoryTaskNo } from './fund-history';

describe('fund history presentation', () => {
  it.each([
    ['PT-123-456-01', 'PT-123-456'],
    ['PC-123-456-100', 'PC-123-456'],
    ['QDA-MUA-123-456-01-IN', 'QDA-MUA-123-456'],
    ['QDA-MUA-123-456-OUT', 'QDA-MUA-123-456'],
    ['QDA-BAN-123-456-02-OUT', 'QDA-BAN-123-456'],
    ['QDA-BAN-123-456-IN', 'QDA-BAN-123-456'],
    ['CKNB-123-456-OUT', 'CKNB-123-456'],
    ['CKNB-123-456-IN', 'CKNB-123-456'],
    ['DEBT-BATCH-123-456-1', 'DEBT-BATCH-123-456'],
    ['DEBT-BATCH-123-456', 'DEBT-BATCH-123-456'],
    ['BM-123-01', 'BM-123-01'],
  ])('groups %s as %s', (number, expected) => {
    expect(fundHistoryTaskNo(number)).toBe(expected);
  });

  it('classifies refunds and reversals by actual bank balance direction', () => {
    expect(bankHistoryDirection({ balance_before: 0, balance_after: 100 })).toBe('RECEIPT');
    expect(bankHistoryDirection({ balance_before: 100, balance_after: 0 })).toBe('EXPENSE');
  });
});
