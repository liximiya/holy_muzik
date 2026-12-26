import { ProviderError, type SourceId } from '@/providers/types';

export interface HttpInit {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface HttpResponse {
  status: number;
  /** Final address after redirects. */
  url: string;
  body: string;
}

export type HttpTransport = (url: string, init: HttpInit) => Promise<HttpResponse>;

type Requester = SourceId | 'lyrics' | 'app';

const DEFAULT_TIMEOUT_MS = 12_000;

/**
 * Plain `fetch`, used in tests and until the native transport is installed.
 *
 * On a phone the app replaces it (see `services/player/native.ts`): while the
 * screen is off React Native pauses JS timers, so a timeout built on
 * `setTimeout` would never fire and playback could hang on a dead connection.
 */
const fetchTransport: HttpTransport = async (url, init) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const forwardAbort = () => controller.abort();
  init.signal?.addEventListener('abort', forwardAbort);
  try {
    const response = await fetch(url, {
      method: init.method ?? 'GET',
      headers: init.headers,
      body: init.body,
      signal: controller.signal,
    });
    return { status: response.status, url: response.url || url, body: await response.text() };
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener('abort', forwardAbort);
  }
};

let transport: HttpTransport = fetchTransport;

export function setHttpTransport(next: HttpTransport): void {
  transport = next;
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function abortError(): Error {
  const error = new Error('Aborted');
  error.name = 'AbortError';
  return error;
}

/** Any HTTP status is returned as is; only a missing connection throws. */
export async function request(source: Requester, url: string, init: HttpInit = {}): Promise<HttpResponse> {
  if (init.signal?.aborted) throw abortError();
  let response: HttpResponse;
  try {
    response = await transport(url, init);
  } catch (error) {
    if (init.signal?.aborted) throw abortError();
    const reason = error instanceof Error ? error.message : String(error);
    throw new ProviderError('network', source, reason);
  }
  if (init.signal?.aborted) throw abortError();
  return response;
}

/** Something on the way to the service has failed. Of pages of Spotify every fourteenth ends like this. */
const HICCUPS = [502, 503, 504];

export async function getText(source: Requester, url: string, init: HttpInit = {}): Promise<string> {
  let response = await request(source, url, init);
  if (HICCUPS.includes(response.status) && !init.body) response = await request(source, url, init);
  if (response.status < 200 || response.status >= 300) {
    const code = response.status === 404 ? 'not_found' : 'http';
    throw new ProviderError(code, source, `HTTP ${response.status}`, response.status);
  }
  return response.body;
}

export async function getJson(source: Requester, url: string, init: HttpInit = {}): Promise<unknown> {
  const text = await getText(source, url, {
    ...init,
    headers: { Accept: 'application/json', ...init.headers },
  });
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ProviderError('parse', source, 'Response is not JSON');
  }
}

export function postJson(
  source: Requester,
  url: string,
  body: unknown,
  init: HttpInit = {},
): Promise<unknown> {
  return getJson(source, url, {
    ...init,
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...init.headers },
  });
}

export const DESKTOP_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

export const MOBILE_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
