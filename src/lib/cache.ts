/**
 * Small persistent key-value store with expiry, for things like SoundCloud's
 * public client id. The app plugs MMKV in at startup (`store/storage.ts`);
 * tests and scripts use plain memory.
 */

export interface KeyValueStore {
  get(key: string): string | undefined;
  set(key: string, value: string): void;
  remove(key: string): void;
}

function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    get: (key) => map.get(key),
    set: (key, value) => void map.set(key, value),
    remove: (key) => void map.delete(key),
  };
}

let store: KeyValueStore = memoryStore();

export function setKeyValueStore(next: KeyValueStore): void {
  store = next;
}

export const cache = {
  get(key: string): string | undefined {
    const raw = store.get(`cache.${key}`);
    if (!raw) return undefined;
    const split = raw.indexOf('|');
    if (Number(raw.slice(0, split)) < Date.now()) {
      store.remove(`cache.${key}`);
      return undefined;
    }
    return raw.slice(split + 1);
  },
  set(key: string, value: string, ttlMs: number): void {
    store.set(`cache.${key}`, `${Date.now() + ttlMs}|${value}`);
  },
  remove(key: string): void {
    store.remove(`cache.${key}`);
  },
};
