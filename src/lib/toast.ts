import { create } from 'zustand';

import type { MessageKey, MessageParams } from '@/i18n';

export interface Toast {
  key: MessageKey;
  params?: MessageParams;
}

export const useToast = create<{ toast: (Toast & { id: number }) | null }>()(() => ({ toast: null }));

let lastId = 0;

/** A new message replaces the previous one. */
export function showToast(toast: Toast): void {
  useToast.setState({ toast: { ...toast, id: ++lastId } });
}
