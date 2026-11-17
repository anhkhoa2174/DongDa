import type { Dayjs } from 'dayjs';
import { formatUsd, formatVnd, formatWuMtcn } from '@/shared/utils/formatters';

type TransactionMessageValues = {
  customerName?: string;
  customerPhone?: string;
  currentAddress?: string;
  identityAddress?: string;
  identityDocumentType?: string;
  identityDocumentNumber?: string;
  identityExpiryDate?: Dayjs;
  identityIssueDate?: Dayjs;
  receiverDateOfBirth?: Dayjs;
  identityIssuingCountry?: string;
  countryOfBirth?: string;
  employmentStatus?: string;
  receivePurpose?: string;
  hasVisa?: boolean;
  visaNumber?: string;
  visaExpiryDate?: Dayjs;
  visaIssueDate?: Dayjs;
};

type TransactionMessageInput = {
  provider: 'WU' | 'MG';
  reference?: string;
  amount?: number;
  currency?: 'USD' | 'VND';
  customer: TransactionMessageValues;
};

const separator = '——————————';

export function buildTransactionMessage({ provider, reference, amount, currency, customer }: TransactionMessageInput) {
  const text = (value?: string) => value?.trim() ?? '';
  const date = (value?: Dayjs) => value?.isValid() ? value.format('DD/MM/YYYY') : '';
  const identityLabel = customer.identityDocumentType === 'PASSPORT'
    ? 'Hộ chiếu'
    : customer.identityDocumentType === 'CCCD' ? 'CCCD' : 'CCCD/Hộ chiếu';
  const formattedAmount = amount && Number.isFinite(amount) && amount > 0 && currency
    ? currency === 'USD' ? formatUsd(amount) : formatVnd(amount)
    : 'TỰ ĐIỀN';

  return [
    `${provider === 'WU' ? 'MTCN' : 'Reference Number'}: ${provider === 'WU' ? formatWuMtcn(reference) : text(reference)}`,
    `Họ và tên: ${text(customer.customerName)}`,
    `Số tiền: ${formattedAmount}`,
    separator,
    `Địa chỉ: ${text(customer.currentAddress)}`,
    `Địa chỉ 2 (nếu có): ${text(customer.identityAddress)}`,
    `Số điện thoại: ${text(customer.customerPhone)}`,
    separator,
    `${identityLabel}: ${text(customer.identityDocumentNumber)}`,
    `Ngày hết hạn: ${date(customer.identityExpiryDate)}`,
    `Ngày cấp: ${date(customer.identityIssueDate)}`,
    `Ngày sinh: ${date(customer.receiverDateOfBirth)}`,
    `NƯỚC CẤP: ${text(customer.identityIssuingCountry)}`,
    `NƠI SINH: ${text(customer.countryOfBirth)}`,
    separator,
    `Nghề nghiệp: ${text(customer.employmentStatus)}`,
    `Mục đích giao dịch: ${text(customer.receivePurpose)}`,
    separator,
    `Số VISA (Nếu có): ${customer.hasVisa ? text(customer.visaNumber) : ''}`,
    `Ngày hết hạn: ${customer.hasVisa ? date(customer.visaExpiryDate) : ''}`,
    `Ngày cấp: ${customer.hasVisa ? date(customer.visaIssueDate) : ''}`,
  ].join('\n');
}
