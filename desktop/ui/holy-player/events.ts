/** News of the player for the app: the same names as on a phone. */
type Listener = (event: never) => void;

const listeners = new Map<string, Set<Listener>>();

export function addListener(name: string, listener: Listener) {
  const all = listeners.get(name) ?? new Set();
  listeners.set(name, all.add(listener));
  return { remove: () => void all.delete(listener) };
}

export function emit(name: string, event?: unknown): void {
  for (const listener of [...(listeners.get(name) ?? [])]) listener(event as never);
}
