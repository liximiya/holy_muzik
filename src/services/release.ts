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

/** Which of the apps is asking. */
export type Kind = 'phone' | 'tv' | 'pc';

const PROCESSORS = ['arm64-v8a', 'armeabi-v7a', 'x86_64', 'x86'];

/**
 * The file of a release that is meant for this device, by its name:
 *  - `Holy-Setup-….exe` is for a computer;
 *  - an `.apk` with `tv` in its name is only for televisions, with `phone` or `mobile` only for phones,
 *    and any other is for both;
 *  - of those the one for this processor is taken, or else the one that names none.
 */
function fileFor(names: readonly string[], kind: Kind, processors: readonly string[]): string | undefined {
  const has = (name: string, word: string) =>
    name
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .includes(word);
  if (kind === 'pc') return names.find((name) => /setup.*\.exe$/i.test(name));
  const apks = names.filter((name) => /\.apk$/i.test(name));
  const isTv = (name: string) => has(name, 'tv');
  const isPhone = (name: string) => has(name, 'phone') || has(name, 'mobile');
  const [own, others] = kind === 'tv' ? [isTv, isPhone] : [isPhone, isTv];
  const isFor = (name: string, processor: string) =>
    name.toLowerCase().includes(processor.toLowerCase()) && !(processor === 'x86' && /x86_64/i.test(name));
  const suits = (some: readonly string[]) =>
    processors.map((processor) => some.find((name) => isFor(name, processor))).find(Boolean) ??
    some.find((name) => !PROCESSORS.some((processor) => isFor(name, processor)));
  return suits(apks.filter(own)) ?? suits(apks.filter((name) => !own(name) && !others(name)));
}

/** A release of GitHub as this device sees it. */
export function readRelease(json: unknown, kind: Kind, processors: readonly string[]): Release | null {
  // The tag may say more than the version: `v0.3.0`, `pc-0.3.1`.
  const version = /\d+(\.\d+)+/.exec(str(at(json, 'tag_name')) ?? '')?.[0];
  if (!version) return null;
  const assets = list(at(json, 'assets'));
  const name = fileFor(
    assets.flatMap((asset) => str(at(asset, 'name')) ?? []),
    kind,
    processors,
  );
  const asset = assets.find((one) => name !== undefined && at(one, 'name') === name);
  const url = str(at(asset, 'browser_download_url'));
  const sha256 = /^sha256:([0-9a-f]{64})$/i.exec(str(at(asset, 'digest')) ?? '')?.[1]?.toLowerCase();
  return {
    version,
    notes: plainNotes(str(at(json, 'body')) ?? ''),
    page: str(at(json, 'html_url')) ?? `${REPOSITORY}/releases`,
    file: url ? { url, size: num(at(asset, 'size')) ?? 0, sha256: sha256 ?? null } : null,
  };
}

/** The newest of all releases that has something for this device. One for a computer says nothing to a phone. */
export function newestFor(json: unknown, kind: Kind, processors: readonly string[]): Release | null {
  let newest: Release | null = null;
  for (const one of list(json)) {
    if (at(one, 'draft') === true || at(one, 'prerelease') === true) continue;
    const release = readRelease(one, kind, processors);
    if (release?.file && (!newest || isNewer(release.version, newest.version))) newest = release;
  }
  return newest;
}
