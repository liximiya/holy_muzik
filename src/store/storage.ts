import { createMMKV } from 'react-native-mmkv';
import type { StateStorage } from 'zustand/middleware';

import { setKeyValueStore } from '@/lib/cache';

/** Settings, the queue and small caches. Read synchronously, so the first frame is already right. */
export const storage = createMMKV({ id: 'holy' });

setKeyValueStore({
  get: (key) => storage.getString(key),
  set: (key, value) => storage.set(key, value),
  remove: (key) => void storage.remove(key),
});

export const persistentStorage: StateStorage = {
  getItem: (key) => storage.getString(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
  removeItem: (key) => void storage.remove(key),
};

export function readJson<T>(key: string): T | null {
  const text = storage.getString(key);
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export function writeJson(key: string, value: unknown): void {
  storage.set(key, JSON.stringify(value));
}
