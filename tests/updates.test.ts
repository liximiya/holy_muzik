import { describe, expect, it } from 'vitest';

import { isNewer, newestFor, plainNotes, readRelease } from '@/services/release';

it('compares versions as numbers, not as text', () => {
  expect(isNewer('v0.10.0', '0.9.1')).toBe(true);
  expect(isNewer('1.0', '0.9.9')).toBe(true);
  expect(isNewer('0.9.1', '0.9.1')).toBe(false);
  expect(isNewer('0.9.0', '0.9.1')).toBe(false);
  expect(isNewer('', '0.1.0')).toBe(false);
});

it('shows notes without the signs of Markdown', () => {
  expect(
    plainNotes('## Новое\r\n\r\n- **Стекло** везде\n* [Плейлисты](https://x.y) `списком`\n![](a.png)'),
  ).toBe('Новое\n• Стекло везде\n• Плейлисты списком');
});

describe('a release of GitHub', () => {
  const asset = (name: string, digest?: string) => ({
    name,
    size: 40_000_000,
    browser_download_url: `https://github.com/x/releases/download/v1/${name}`,
    digest,
  });
  const release = (...assets: object[]) => ({
    tag_name: 'v0.3.0',
    html_url: 'https://page',
    body: 'Новое',
    assets,
  });
  const hash = 'a'.repeat(64);

  it('gives the file for the processor of the phone', () => {
    const json = release(
      asset('Holy-0.3.0-x86_64.apk'),
      asset('Holy-0.3.0-armeabi-v7a.apk'),
      asset('Holy-0.3.0-arm64-v8a.apk', `sha256:${hash}`),
      asset('Holy-0.3.0-arm64-v8a.apk.txt'),
    );
    const found = readRelease(json, 'phone', ['arm64-v8a', 'armeabi-v7a']);
    expect(found).toMatchObject({ version: '0.3.0', notes: 'Новое', page: 'https://page' });
    expect(found?.file?.url).toContain('arm64-v8a.apk');
    expect(found?.file?.sha256).toBe(hash);
    expect(readRelease(json, 'phone', ['armeabi-v7a'])?.file?.url).toContain('armeabi-v7a.apk');
    // An old tablet with Intel must not get the build for 64 bits.
    expect(readRelease(json, 'phone', ['x86'])?.file).toBeNull();
  });

  it('takes the one for all phones when there is none for this one', () => {
    const json = release(asset('Holy-0.3.0-x86_64.apk'), asset('Holy-0.3.0.apk'));
    expect(readRelease(json, 'phone', ['arm64-v8a'])?.file?.url).toContain('Holy-0.3.0.apk');
  });

  it('is nothing without a version', () => {
    expect(readRelease({ message: 'Not Found' }, 'phone', ['arm64-v8a'])).toBeNull();
    expect(readRelease({ tag_name: 'v1.0.0' }, 'phone', ['arm64-v8a'])).toMatchObject({
      version: '1.0.0',
      file: null,
    });
  });

  describe('is only for those it was made for', () => {
    const arm = ['arm64-v8a', 'armeabi-v7a'];
    const one = (tag: string, ...names: string[]) => ({
      ...release(...names.map((name) => asset(name))),
      tag_name: tag,
    });
    const names = ['holy-1.0.0-arm64-v8a.apk', 'holy-1.0.0-universal.apk', 'holy-tv-1.0.0-armeabi-v7a.apk'];
    const urlOf = (json: object, kind: 'phone' | 'tv' | 'pc', processors = arm) =>
      readRelease(json, kind, processors)?.file?.url.split('/').pop();

    it('by the names of its files', () => {
      const json = one('v1.0.0', ...names, 'Holy-Setup-1.0.0.exe');
      expect(urlOf(json, 'phone')).toBe('holy-1.0.0-arm64-v8a.apk');
      expect(urlOf(json, 'phone', ['x86'])).toBe('holy-1.0.0-universal.apk');
      expect(urlOf(json, 'tv')).toBe('holy-tv-1.0.0-armeabi-v7a.apk');
      expect(urlOf(json, 'pc')).toBe('Holy-Setup-1.0.0.exe');
      // There is none of its own: a television takes the one for all.
      expect(urlOf(one('v1', 'a.apk'), 'tv')).toBeUndefined();
      expect(urlOf(one('v1.0', 'holy-universal.apk'), 'tv')).toBe('holy-universal.apk');
      expect(urlOf(one('v1.0', 'holy-phone-universal.apk'), 'tv')).toBeUndefined();
    });

    it('and the newest of those is taken', () => {
      const all = [
        one('pc-v1.2.0', 'Holy-Setup-1.2.0.exe'),
        { ...one('v9.0.0', 'holy-universal.apk', 'Holy-Setup-9.0.0.exe'), prerelease: true },
        one('v1.0.0', 'holy-universal.apk', 'Holy-Setup-1.0.0.exe'),
        one('tv-v1.1.0', 'holy-tv.apk'),
      ];
      expect(newestFor(all, 'pc', [])?.version).toBe('1.2.0');
      expect(newestFor(all, 'tv', arm)?.version).toBe('1.1.0');
      expect(newestFor(all, 'phone', arm)?.version).toBe('1.0.0');
      expect(newestFor({ message: 'Not Found' }, 'phone', arm)).toBeNull();
    });
  });
});
