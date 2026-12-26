import { at, list, num, str } from '@/lib/json';

export const REPOSITORY = 'https://github.com/liximiya/holy_muzik';

export interface Release {
  version: string;
  /** What is new, as plain text. */
  notes: string;
  /** The page of the release. */
  page: string;
  /** The build for this phone. */
  file: { url: string; size: number; sha256: string | null } | null;
}

/** True if `candidate` (like "v0.10.0") is newer than `current`. */
export function isNewer(candidate: string, current: string): boolean {
  const parts = (version: string) => (version.match(/\d+/g) ?? []).slice(0, 3).map(Number);
  const [next, now] = [parts(candidate), parts(current)];
  for (let i = 0; i < 3; i++) {
    const difference = (next[i] ?? 0) - (now[i] ?? 0);
    if (difference !== 0) return difference > 0;
  }
  return false;
}

/** The first screen of the notes without the signs of Markdown. */
export function plainNotes(markdown: string): string {
  return markdown
    .replace(/\r/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*#+\s*/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '• ')
    .replace(/[*_`]{1,3}([^*_`\n]+)[*_`]{1,3}/g, '$1')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 10)
    .join('\n');
}

/** Release `json` of GitHub, with the file that suits a phone with these `processors`. */
export function readRelease(json: unknown, processors: readonly string[]): Release | null {
  const version = (str(at(json, 'tag_name')) ?? '').replace(/^v/i, '');
  if (!version) return null;
  const files = list(at(json, 'assets')).flatMap((asset) => {
    const name = str(at(asset, 'name'))?.toLowerCase() ?? '';
    const url = str(at(asset, 'browser_download_url'));
    if (!url || !name.endsWith('.apk')) return [];
    const sha256 = /^sha256:([0-9a-f]{64})$/i.exec(str(at(asset, 'digest')) ?? '')?.[1]?.toLowerCase();
    return [{ name, url, size: num(at(asset, 'size')) ?? 0, sha256: sha256 ?? null }];
  });
  const isFor = (name: string, processor: string) =>
    name.includes(processor.toLowerCase()) && !(processor === 'x86' && name.includes('x86_64'));
  const known = ['arm64-v8a', 'armeabi-v7a', 'x86_64', 'x86'];
  const file =
    processors.map((processor) => files.find(({ name }) => isFor(name, processor))).find(Boolean) ??
    // One file for all phones.
    files.find(({ name }) => !known.some((processor) => isFor(name, processor)));
  return {
    version,
    notes: plainNotes(str(at(json, 'body')) ?? ''),
    page: str(at(json, 'html_url')) ?? `${REPOSITORY}/releases`,
    file: file ? { url: file.url, size: file.size, sha256: file.sha256 } : null,
  };
}
