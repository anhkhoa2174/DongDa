import { App } from 'antd';
import type { FormInstance } from 'antd';
import dayjs from 'dayjs';
import { useCallback, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuthStore } from '@/modules/auth/model/auth.store';
import {
  deserializeDraftValues,
  draftTitle,
  serializeDraftValues,
  useTransactionDraftStore,
  type TransactionDraftType,
} from '../model/transactionDraft.store';

/**
 * Gắn nháp vào 1 form giao dịch. Mở `?draft=<id>` → nạp lại giá trị đã lưu vào form.
 * `saveDraft` lưu/ghi đè nháp hiện tại; gọi `clearDraft` sau khi tạo giao dịch thành công.
 */
export function useTransactionDraft(type: TransactionDraftType, form: FormInstance) {
  const { message } = App.useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const draftId = searchParams.get('draft');
  const ownerId = useAuthStore((state) => state.user?.id);
  const draft = useTransactionDraftStore((state) => state.drafts.find(
    (item) => item.id === draftId && item.ownerId === ownerId && item.type === type,
  ));
  const upsert = useTransactionDraftStore((state) => state.upsert);
  const remove = useTransactionDraftStore((state) => state.remove);
  const loadedId = useRef<string | null>(null);

  useEffect(() => {
    if (!draft || loadedId.current === draft.id) return;
    loadedId.current = draft.id;
    form.setFieldsValue(deserializeDraftValues(draft.values));
  }, [draft, form]);

  const setDraftParam = useCallback((id: string | null) => {
    setSearchParams((params) => {
      const next = new URLSearchParams(params);
      if (id) next.set('draft', id);
      else next.delete('draft');
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  const saveDraft = useCallback(() => {
    if (!ownerId) return;
    const values = serializeDraftValues(form.getFieldsValue(true));
    const now = dayjs().toISOString();
    const id = draft?.id ?? crypto.randomUUID();
    upsert({
      id,
      type,
      ownerId,
      title: draftTitle(type, values),
      values,
      createdAt: draft?.createdAt ?? now,
      updatedAt: now,
    });
    loadedId.current = id;
    if (!draft) setDraftParam(id);
    void message.success('Đã lưu nháp — mở lại ở tab "Nháp" trang Giao dịch');
  }, [draft, form, message, ownerId, setDraftParam, type, upsert]);

  const clearDraft = useCallback(() => {
    if (!draftId) return;
    remove(draftId);
    loadedId.current = null;
    setDraftParam(null);
  }, [draftId, remove, setDraftParam]);

  return { draftId: draft?.id ?? null, saveDraft, clearDraft };
}

/** Nháp của người dùng hiện tại (mới lưu trước). */
export function useMyTransactionDrafts() {
  const ownerId = useAuthStore((state) => state.user?.id);
  const drafts = useTransactionDraftStore((state) => state.drafts);
  return drafts.filter((draft) => draft.ownerId === ownerId);
}
