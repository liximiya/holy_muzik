/**
 * Asks each image host for a cover of the size that is really shown. Decoding a
 * 1000 px cover for a 52 dp row is the quickest way to make a cheap phone stutter.
 */

const SOUNDCLOUD_SIZES = [120, 200, 300, 500];
const YANDEX_SIZES = [100, 200, 300, 400, 600, 800, 1000];
const AUDIUS_SIZES = [150, 480, 1000];

function atLeast(sizes: number[], wanted: number): number {
  return sizes.find((size) => size >= wanted) ?? sizes[sizes.length - 1] ?? wanted;
}

export function artworkAt(url: string | undefined, pixels: number): string | undefined {
  if (!url) return undefined;
  const size = Math.round(pixels);

  if (url.includes('googleusercontent.com') || url.includes('ggpht.com')) {
    return url.replace(/=(w\d+-h\d+|s\d+).*$/, `=w${size}-h${size}-l90-rj`);
  }
  if (url.includes('dzcdn.net')) {
    return url.replace(/\/\d+x\d+-/, `/${size}x${size}-`);
  }
  if (url.includes('mzstatic.com')) {
    return url.replace(/\/(\d+x\d+|\{w\}x\{h\})(bb|sr|\{c\})[^/]*$/, `/${size}x${size}bb.jpg`);
  }
  if (url.includes('sndcdn.com')) {
    const pick = atLeast(SOUNDCLOUD_SIZES, size);
    return url.replace(/-(large|t\d+x\d+)\.(jpg|png)/, `-t${pick}x${pick}.$2`);
  }
  if (url.includes('avatars.yandex.net') || url.includes('avatars.mds.yandex.net')) {
    const pick = atLeast(YANDEX_SIZES, size);
    // Covers of playlists have a date after the size.
    return url.replace(/\/(%%|\d+x\d+)(?=\?|$)/, `/${pick}x${pick}`);
  }
  if (url.includes('i.ytimg.com')) {
    // The two sizes without black bars. Old clips have no large one, so whoever asks for it
    // shows the small one first.
    const name = size > 512 ? 'hq720' : 'mqdefault';
    return url.replace(/\/vi(?:_webp)?\/([\w-]+)\/.*$/, `/vi/$1/${name}.jpg`);
  }
  if (url.includes('/image/ab67616d')) {
    // Spotify has three sizes of an album cover: 64, 300 and 640, each with its own code.
    const pick = size <= 64 ? '4851' : size <= 300 ? '1e02' : 'b273';
    return url.replace(/ab67616d0000(4851|1e02|b273)/, `ab67616d0000${pick}`);
  }
  if (/\/\d+x\d+\.jpg$/.test(url)) {
    const pick = atLeast(AUDIUS_SIZES, size);
    return url.replace(/\/\d+x\d+\.jpg$/, `/${pick}x${pick}.jpg`);
  }
  return url;
}
