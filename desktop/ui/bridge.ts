/** What `main/preload.js` lets the page ask from the window it lives in. */
interface Bridge {
  ask<T>(name: string, ...args: unknown[]): Promise<T>;
  tell(name: string, ...args: unknown[]): void;
  askAtOnce<T>(name: string, ...args: unknown[]): T;
  /** Returns how to stop listening. */
  on(name: string, listener: (...args: never[]) => void): () => void;
  pathOf(file: File): string;
}

export const holy = (globalThis as unknown as { holy: Bridge }).holy;
