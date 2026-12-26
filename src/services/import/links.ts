import { MOBILE_USER_AGENT, request } from '@/lib/http';
import { audius, providerOf, providers } from '@/providers/registry';
import { ProviderError, type Collection, type LinkTarget, type Track } from '@/providers/types';

export type OpenedLink = { type: 'track'; track: Track } | { type: 'collection'; collection: Collection };

/** Share buttons produce these; the real address is behind a redirect. */
const SHORTENERS = [
  'on.soundcloud.com',
  'link.deezer.com',
  'deezer.page.link',
  'dzr.page.link',
  'spotify.link',
  'spotify.app.link',
  'spoti.fi',
  'apple.co',
];

export function isShortLink(url: URL): boolean {
  return SHORTENERS.includes(url.hostname);
}

/** First web address in a text: people paste "Listen to X on Spotify https://…". */
export function findUrl(text: string): URL | null {
  const found = text.match(/https?:\/\/[^\s<>"']+/i)?.[0];
  const bare = text.trim().match(/^(?:[\w-]+\.)+[a-z]{2,}\/\S+$/i)?.[0];
  const candidate = found ?? (bare ? `https://${bare}` : undefined);
  if (!candidate) return null;
  try {
    return new URL(candidate.replace(/[),.!?]+$/, ''));
  } catch {
    return null;
  }
}

export function parseLink(url: URL): LinkTarget | null {
  for (const provider of providers) {
    const target = provider.parseLink?.(url);
    if (target) return target;
  }
  return null;
}

export function isMusicLink(text: string): boolean {
  const url = findUrl(text);
  return url !== null && (isShortLink(url) || parseLink(url) !== null);
}

/** What to look for if a shared text has no link we know: it may be a line of a song. */
export function queryIn(text: string): string {
  const words = text
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/["“”„«»*_#\s]+/g, ' ')
    .trim();
  return words.length > 90 ? words.slice(0, 90).replace(/\s+\S*$/, '') : words;
}

async function expand(url: URL, signal?: AbortSignal): Promise<LinkTarget | null> {
  const response = await request('app', url.toString(), {
    signal,
    headers: { 'User-Agent': MOBILE_USER_AGENT },
  });
  const redirected = findUrl(response.url);
  const direct = redirected && parseLink(redirected);
  if (direct) return direct;
  // Some shorteners redirect with a script; the address is still in the page.
  for (const [address] of response.body.matchAll(/https?:\/\/[^\s<>"'\\]+/g)) {
    const inner = findUrl(address);
    const target = inner && parseLink(inner);
    if (target) return target;
  }
  return null;
}

/** Opens a track, album, artist or playlist link of any supported service. */
export async function openLink(text: string, signal?: AbortSignal): Promise<OpenedLink> {
  const url = findUrl(text);
  if (!url) throw new ProviderError('unsupported', 'app', 'No link in the text');
  const target = parseLink(url) ?? (isShortLink(url) ? await expand(url, signal) : null);
  if (!target) throw new ProviderError('unsupported', 'app', 'This link is not supported');

  if (target.type === 'track') {
    const provider = providerOf(target.source);
    if (!provider.getTrack) {
      throw new ProviderError('unsupported', target.source, 'Tracks cannot be opened by link');
    }
    let { sourceId } = target;
    if (target.source === 'audius') sourceId = await audius.resolvePath(sourceId, signal);
    return { type: 'track', track: await provider.getTrack(sourceId, signal) };
  }

  const provider = providerOf(target.ref.source);
  if (!provider.getCollection) {
    throw new ProviderError('unsupported', target.ref.source, 'Playlists cannot be opened by link');
  }
  let { ref } = target;
  if (ref.source === 'audius') {
    ref = { ...ref, sourceId: await audius.resolvePath(ref.sourceId, signal) };
  }
  return { type: 'collection', collection: await provider.getCollection(ref, signal) };
}
