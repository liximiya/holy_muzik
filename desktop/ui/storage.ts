import type { StateStorage } from 'zustand/middleware';

import { setKeyValueStore } from '@/lib/cache';

import { holy } from './bridge';

/** All of it is here from the beginning, so the first picture is already right. */
const notes = new Map(holy.askAtOnce<[string, string][]>('notes:all'));

export const storage = {
  getString: (key: string) => notes.get(key),
  set(key: string, value: string) {
    if (notes.get(key) === value) return;
    notes.set(key, value);
    holy.tell('notes:set', key, value);
  },
  remove(key: string) {
    if (!notes.delete(key)) return false;
    holy.tell('notes:set', key, null);
    return true;
  },
};

setKeyValueStore({
  get: storage.getString,
  set: storage.set,
  remove: (key) => void storage.remove(key),
});

export const persistentStorage: StateStorage = {
  getItem: (key) => storage.getString(key) ?? null,
  setItem: storage.set,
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
