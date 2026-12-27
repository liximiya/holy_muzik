import HolyPlayer from 'holy-player';

import { setHttpTransport } from '@/lib/http';
import { setTimer } from '@/lib/wait';

let lastId = 0;

/** Requests and pauses that go on while the screen is off. Why: see `NativeHttp.kt`. */
export function installNative(): void {
  setTimer((ms) => HolyPlayer.wait(ms));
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
