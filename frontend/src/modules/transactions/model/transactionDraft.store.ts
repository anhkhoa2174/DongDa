import dayjs from 'dayjs';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

/**
 * Nháp form giao dịch — lưu trên trình duyệt (localStorage), tách theo người dùng.
 * Nháp KHÔNG phải giao dịch: không gửi backend, không ghi sổ/quỹ. Tạo giao dịch từ nháp
 * vẫn đi qua đúng luồng tạo + validate như bình thường, rồi nháp tự xóa.
 */
export type TransactionDraftType = 'WU' | 'MG' | 'FX' | 'DOMESTIC';

export interface TransactionDraft {
  id: string;
  type: TransactionDraftType;
  ownerId: string;
  title: string;
  values: Record<string, unknown>; // đã serialize (Dayjs → { __dayjs: ISO })
  createdAt: string;
  updatedAt: string;
}

export const TRANSACTION_DRAFT_META: Record<TransactionDraftType, { label: string; path: string }> = {
  WU: { label: 'Western Union', path: '/western-union/workspace' },
  MG: { label: 'MoneyGram', path: '/moneygram/workspace' },
  FX: { label: 'Mua/Bán ngoại tệ', path: '/foreign-exchange/workspace' },
  DOMESTIC: { label: 'Chuyển tiền', path: '/domestic-transfer/transactions' },
};

type DraftState = {
  drafts: TransactionDraft[];
  upsert: (draft: TransactionDraft) => void;
  remove: (id: string) => void;
};

export const useTransactionDraftStore = create<DraftState>()(
  persist(
    (set) => ({
      drafts: [],
      upsert: (draft) => set((state) => ({
        drafts: [draft, ...state.drafts.filter((item) => item.id !== draft.id)],
      })),
      remove: (id) => set((state) => ({ drafts: state.drafts.filter((item) => item.id !== id) })),
    }),
    { name: 'dongda-transaction-drafts', storage: createJSONStorage(() => localStorage) },
  ),
);

const DAYJS_KEY = '__dayjs';

export function serializeDraftValues(values: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) continue;
    out[key] = dayjs.isDayjs(value) ? { [DAYJS_KEY]: value.toISOString() } : value;
  }
  return out;
}

export function deserializeDraftValues(values: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    out[key] = value && typeof value === 'object' && DAYJS_KEY in value
      ? dayjs((value as Record<string, string>)[DAYJS_KEY])
      : value;
  }
  return out;
}

// Tên gợi nhớ của nháp: mã tham chiếu / tên khách / số tiền đầu tiên có giá trị.
export function draftTitle(type: TransactionDraftType, values: Record<string, unknown>): string {
  const pick = (...keys: string[]) => keys
    .map((key) => values[key])
    .find((value) => typeof value === 'string' ? value.trim() : typeof value === 'number' && value > 0);
  const reference = pick('mtcn', 'referenceNo', 'reference');
  const customer = pick('customerName', 'senderName', 'receiverName');
  const parts = [reference, customer].filter(Boolean).map(String);
  return parts.length ? parts.join(' · ') : `Nháp ${TRANSACTION_DRAFT_META[type].label}`;
}
