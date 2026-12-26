import HolyPlayer from 'holy-player';

import { setHttpTransport } from '@/lib/http';

let lastId = 0;

/** Sends provider requests through the native client. Why: see `NativeHttp.kt`. */
export function installNativeHttp(): void {
  setHttpTransport(async (url, init) => {
    const id = ++lastId;
    const cancel = () => HolyPlayer.httpCancel(id);
    init.signal?.addEventListener('abort', cancel);
    try {
      return await HolyPlayer.httpRequest(id, url, {
        method: init.method ?? 'GET',
        headers: init.headers ?? {},
        body: init.body,
        timeoutMs: init.timeoutMs ?? 12_000,
      });
    } finally {
      init.signal?.removeEventListener('abort', cancel);
    }
  });
}
