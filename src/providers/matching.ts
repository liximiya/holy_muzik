import type { MergedTrack, SourceId, Track } from './types';

/**
 * Decides whether two tracks from different services are the same recording.
 * Everything runs on normalised text: lower case, no accents, Cyrillic spelled
 * in Latin, so "Кино — Группа крови" and "Kino - Gruppa Krovi" compare equal.
 */

type Comparable = Pick<Track, 'title' | 'artist' | 'durationMs'> & { source?: SourceId };

const CYRILLIC: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ж: 'zh',
  з: 'z',
  и: 'i',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'c',
  ч: 'ch',
  ш: 'sh',
  щ: 'sch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
  і: 'i',
  є: 'e',
  ґ: 'g',
  ә: 'a',
  ғ: 'g',
  қ: 'k',
  ң: 'n',
  ө: 'o',
  ұ: 'u',
  ү: 'u',
  һ: 'h',
};

/** What becomes of a character: other letters, a space between two words, or nothing. */
function spell(char: string): string {
  const code = char.charCodeAt(0);
  const isAccent = code >= 0x300 && code <= 0x36f;
  if (isAccent || /['’`"“”«»]/.test(char)) return '';
  const letters = CYRILLIC[char] ?? char;
  return letters === '' || /[\p{L}\p{N}]/u.test(letters) ? letters : ' ';
}

/** There are few different characters, so each is looked at only once. */
const spelling = new Map<string, string>();

export function normalize(text: string): string {
  let out = '';
  let isGap = false;
  for (const char of text.normalize('NFKD').toLowerCase().replace(/&/g, ' and ')) {
    let letters = spelling.get(char);
    if (letters === undefined) {
      letters = spell(char);
      spelling.set(char, letters);
    }
    if (letters === ' ') {
      isGap = out !== '';
    } else if (letters) {
      out += isGap ? ` ${letters}` : letters;
      isGap = false;
    }
  }
  return out;
}

const MANY = 3000;

/**
 * The same names are compared again and again: in a list, in a queue, in the whole library. Those
 * that nobody has asked about for a long time are forgotten.
 */
function remembering<T>(work: (text: string) => T): (text: string) => T {
  let recent = new Map<string, T>();
  let older = recent;
  return (text) => {
    const known = recent.get(text);
    if (known !== undefined) return known;
    const answer = older.get(text) ?? work(text);
    if (recent.size >= MANY) {
      older = recent;
      recent = new Map();
    }
    recent.set(text, answer);
    return answer;
  };
}

/** Recordings that share a title but are different: a remix must not replace the original. */
const VERSIONS: [string, RegExp][] = [
  ['live', /\b(live|koncert\w*|laiv|na bis)\b/],
  ['remix', /\b(remix\w*|remiks\w*|rmx|bootleg|mashup|flip|vip mix|club mix|dance mix)\b/],
  [
    'cover',
    /\b(cover|kaver\w*|tribute|in the style of|originally performed|made famous|version of|rendition\w*|music box|8 bit|chiptune)\b/,
  ],
  ['karaoke', /\b(karaoke|instrumental\w*|minus|minusovka|backing track)\b/],
  ['slowed', /\b(slowed|slow version|slowverb|daycore|zamedlen\w*|reverb\w*)\b/],
  ['sped', /\b(sped ?up+|speed(ed)? ?up+|speed version|nightcore|uskoren\w*)\b/],
  ['acoustic', /\b(acoustic|akustik\w*|akusticheskaya|unplugged)\b/],
  ['piano', /\b(piano version|orchestral version|symphonic version|string quartet)\b/],
  ['demo', /\b(demo)\b/],
  ['8d', /\b(8d)\b/],
];

const VERSION_WORDS = new RegExp(VERSIONS.map(([, pattern]) => pattern.source).join('|'), 'g');

export const versionsOf = remembering((title): readonly string[] => {
  const text = normalize(title);
  return VERSIONS.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
});

/** Parts of a title that say nothing about which recording it is. */
const NOISE =
  /\b(feat|ft|featuring|prod|prod by|with|official|audio|video|videoclip|clip|klip|lyrics?|lyric video|visuali[sz]er|hd|hq|4k|mv|m v|explicit|clean|remaster\w*|radio edit|single version|album version|bonus track|premera|oficialnyi|tekst|deluxe|original mix)\b/;

export const coreTitle = remembering((title) => {
  const withoutBrackets = title.replace(/[([{][^)\]}]*[)\]}]/g, (group) =>
    NOISE.test(normalize(group)) ? ' ' : group,
  );
  const withoutTail = withoutBrackets
    .replace(/\s+(feat\.?|ft\.?|prod\.?)\s.*$/i, '')
    .replace(/\s+[-–—]\s+([^-–—]*)$/, (tail, words: string) => (NOISE.test(normalize(words)) ? '' : tail));
  const core = normalize(withoutTail);
  return core || normalize(title);
});

/** Without anything in brackets or after a dash: «Sunflower (Spider-Man: Into the Spider-Verse)». */
function shortTitle(title: string): string {
  return coreTitle(title.replace(/[([{][^)\]}]*[)\]}]/g, ' ').replace(/\s+[-–—]\s.*$/, ''));
}

/** Words about the upload and not about the song: «Official Video», «Премьера клипа, 2024». */
const UPLOAD =
  /^(?:(?:official|oficialn\w*|music|audio|video\w*|clip|klip\w*|lyrics?|visuali[sz]er|hd|hq|4k|mv|m v|full|new|premera|premiere|trek\w*|pesn\w*|tekst\w*|20\d\d)(?: |$))+$/;
/** Of these at least one: «(2024)» or «(New)» alone may belong to the title. */
const UPLOAD_SIGN =
  /\b(?:official|oficialn\w*|audio|video\w*|clip|klip\w*|lyrics?|visuali[sz]er|hd|hq|4k|mv|m v|premera|premiere|tekst\w*)\b/;

function isAboutUpload(words: string): boolean {
  const text = normalize(words);
  return UPLOAD.test(text) && UPLOAD_SIGN.test(text);
}

/** A title as it is written on an album, without «(Official Video)» and the like. */
export function tidyTitle(title: string): string {
  const tidy = title
    .replace(/\s*[([{]([^)\]}]*)[)\]}]/g, (group, words: string) => (isAboutUpload(words) ? '' : group))
    .replace(/\s+[-–—|]\s+([^-–—|]*)$/, (tail, words: string) => (isAboutUpload(words) ? '' : tail))
    .trim();
  return tidy || title;
}

const DASH = /^(.+?)\s+[-–—]\s+(.+)$/;

const BETWEEN_ARTISTS = /\s*(?:,|;|\/|\+|&|\bfeat\.?|\bft\.?|\s[xх×]\s|\sи\s|\sand\s|\svs\.?\s)\s*/i;

/** Names with a comma of their own. */
const WHOLE_NAMES =
  /^(tyler, the creator|earth, wind (?:&|and) fire|crosby, stills(?: &|,) nash(?: (?:&|and) young)?|emerson, lake (?:&|and) palmer|blood, sweat (?:&|and) tears|peter, paul (?:&|and) mary)/i;

/** After these there is another artist. The «х» is typed in both alphabets. */
const SURE_SIGN = /\s*[,;]\s*|[\s([]+(?:featuring|feat|ft)\b\.?\s*|\s+[xх×]\s+|\s+vs\.?\s+/i;
/** And these may as well stand inside of one name: «Король и Шут», «Miyagi & Эндшпиль», «AC/DC». */
const UNSURE_SIGN = /(\s*[&+/]\s*|\s+(?:и|and)\s+)/i;

export interface ArtistPiece {
  /** As it is written. All pieces together are the whole line. */
  text: string;
  /** Absent for a sign between two names. */
  name?: string;
}

/** Without the bracket that was opened before the name: «MACAN (feat. A.V.G)». */
const bareName = (text: string) => text.trim().replace(/^([^([]*?)\s*[)\]]$/, '$1');

/**
 * The line of artists in pieces: «Kai Angel, 9mice» → «Kai Angel», «, », «9mice». Names with an unsure
 * sign stay together, unless they are among `several`, those who are known not to be one.
 */
export function piecesOf(artist: string, several: readonly string[] = []): ArtistPiece[] {
  const pieces: ArtistPiece[] = [];
  const add = (text: string) => {
    const name = bareName(text);
    if (text) pieces.push(name ? { text, name } : { text });
  };
  let rest = artist;
  while (rest) {
    const start = WHOLE_NAMES.exec(rest)?.[0].length ?? 0;
    const sign = SURE_SIGN.exec(rest.slice(start));
    const group = sign ? rest.slice(0, start + sign.index) : rest;
    if (several.includes(bareName(group))) {
      group.split(UNSURE_SIGN).forEach((text, index) => (index % 2 ? pieces.push({ text }) : add(text)));
    } else {
      add(group);
    }
    if (!sign) break;
    pieces.push({ text: sign[0] });
    rest = rest.slice(group.length + sign[0].length);
  }
  return pieces;
}

/** Whether nobody but a catalog can tell if this is one artist or several. */
export const isUnsureName = (name: string) => UNSURE_SIGN.test(name) && !WHOLE_NAMES.test(name);

/**
 * The first of several artists, as it is written: «Kai Angel, 9mice» → «Kai Angel». Names with an
 * unsure sign stay together.
 */
export const mainArtist = remembering((artist) => {
  const whole = WHOLE_NAMES.exec(artist)?.[0];
  return whole ?? (artist.split(SURE_SIGN, 1)[0]?.trim() || artist);
});

/** Everybody who sings. Names with an unsure sign stay together. */
export const singersIn = (artist: string): string[] => piecesOf(artist).flatMap(({ name }) => name ?? []);

/** The same with every sign taken for a sign between two artists: enough to compare songs. */
export function namesOf(artist: string): string[] {
  return artist
    .split(BETWEEN_ARTISTS)
    .map((name) => name.trim())
    .filter(Boolean);
}

const GUESTS = /[\s([](?:feat|ft|featuring)\b\.?\s*([^)\]]+)/i;

/** Those whom only the title names: «Feels (feat. Katy Perry & Big Sean)». */
export const guestsIn = (title: string): string => GUESTS.exec(title)?.[1]?.trim() ?? '';

/** `namesOf` together with the guests. */
export function singersOf({ artist, title }: Pick<Track, 'artist' | 'title'>): string[] {
  return [...namesOf(artist), ...namesOf(guestsIn(title))];
}

export function splitArtists(artist: string): string[] {
  return namesOf(artist)
    .map(normalize)
    .filter((name) => name.length > 0);
}

/** Artists begin titles of their uploads with their own name: "Pick A Piper - Sentience". */
export function withoutOwnName(title: string, artist: string): { title: string; artist: string } {
  const [, before, after] = DASH.exec(title) ?? [];
  if (!before || !after) return { title, artist };
  const named = splitArtists(before);
  const own = splitArtists(artist);
  if (!named.some((name) => own.some((other) => likeness(name, other) >= 0.8))) return { title, artist };
  // The title may know more of those who sing.
  return { title: after, artist: named.length > own.length ? before : artist };
}

function bigrams(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  const compact = text.replace(/ /g, '');
  if (compact.length === 1) counts.set(compact, 1);
  for (let i = 0; i < compact.length - 1; i++) {
    const pair = compact.slice(i, i + 2);
    counts.set(pair, (counts.get(pair) ?? 0) + 1);
  }
  return counts;
}

/** Sørensen–Dice over letter pairs: 1 = same text, tolerant to typos and word order. */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const left = bigrams(a);
  const right = bigrams(b);
  let shared = 0;
  let total = 0;
  for (const count of left.values()) total += count;
  for (const [pair, count] of right) {
    total += count;
    shared += Math.min(count, left.get(pair) ?? 0);
  }
  return total === 0 ? 0 : (2 * shared) / total;
}

/** The same for names, however each service has spelled them: "Бьянка" is "Bianka", "Қара" is "Qara". */
function likeness(a: string, b: string): number {
  return Math.max(similarity(a, b), similarity(artistKey(a), artistKey(b)));
}

function artistScore(wanted: string[], found: string[], foundTitle: string): number {
  if (wanted.length === 0) return 0.5;
  const title = ` ${foundTitle} `;
  const scores = wanted.map((name) => {
    let best = title.includes(` ${name} `) ? 0.9 : 0;
    for (const candidate of found) best = Math.max(best, likeness(name, candidate));
    return best >= 0.75 ? best : 0;
  });
  const [main = 0, ...others] = scores;
  const guests = others.length ? others.reduce((sum, score) => sum + score, 0) / others.length : main;
  return main * 0.8 + guests * 0.2;
}

/** By seconds of difference. Of equal ones the closest wins: the words are timed for that very length. */
const DURATION_SCORES: readonly [seconds: number, score: number][] = [
  [1, 1],
  [3, 0.95],
  [7, 0.7],
  [15, 0.3],
];

function durationScore(a: number, b: number): number {
  if (!a || !b) return 0.6; // unknown: neither helps nor hurts much
  const difference = Math.abs(a - b) / 1000;
  let [from, best] = [0, 1];
  for (const [seconds, score] of DURATION_SCORES) {
    if (difference <= seconds) return best + ((score - best) * (difference - from)) / (seconds - from);
    [from, best] = [seconds, score];
  }
  return 0;
}

export const MATCH_THRESHOLD = 0.74;

/**
 * Here the "artist" is a performer and never an uploader. A song that somebody else has called
 * "a-ha - Take On Me" is a cover or a piece of a medley.
 */
const CATALOGS: ReadonlySet<SourceId | undefined> = new Set<SourceId>([
  'yandex',
  'deezer',
  'apple',
  'spotify',
]);

/** 0 = different recordings, 1 = certainly the same one. */
export function matchScore(wanted: Comparable, found: Comparable): number {
  const wantedVersions = versionsOf(wanted.title);
  const foundVersions = versionsOf(found.title);
  const mismatched =
    wantedVersions.some((name) => !foundVersions.includes(name)) ||
    foundVersions.some((name) => !wantedVersions.includes(name));

  const wantedTitle = coreTitle(wanted.title);
  const wantedShort = shortTitle(wanted.title);
  const wantedArtists = splitArtists(wanted.artist);

  // Uploads are often called "Artist - Title", with the uploader as the artist. In a catalog only
  // the guests are named in the title: «Get Lucky (Music Box Version of Daft Punk)» is a cover.
  const isInCatalog = CATALOGS.has(found.source);
  const artists = isInCatalog ? singersOf(found).map(normalize) : splitArtists(found.artist);
  const isUploader = artistScore(wantedArtists, artists, '') === 0;
  if (isUploader && isInCatalog) return 0;
  const dash = DASH.exec(found.title);
  const named = dash?.[1] ? splitArtists(dash[1]) : [];
  const readings: { title: string; short: string; artists: string[] }[] = [
    { title: coreTitle(found.title), short: shortTitle(found.title), artists },
  ];
  if (dash?.[2]) readings.push({ title: coreTitle(dash[2]), short: shortTitle(dash[2]), artists: named });

  const duration = durationScore(wanted.durationMs, found.durationMs);
  // Without a length to confirm it only a typo is forgiven: «Izzo / In the End» is not «In the End».
  const enough = wanted.durationMs && found.durationMs ? 0.6 : 0.85;
  let best = 0;
  for (const reading of readings) {
    const title = Math.max(
      likeness(wantedTitle, reading.title),
      // Services add where a song comes from. The one that has not is still a little better.
      likeness(wantedShort, reading.title) * 0.95,
      likeness(wantedTitle, reading.short) * 0.95,
    );
    const artist = artistScore(wantedArtists, reading.artists, normalize(found.title));
    if (title < enough || artist === 0) continue;
    best = Math.max(best, title * 0.45 + artist * 0.3 + duration * 0.25);
  }
  if (duration === 0) best *= 0.6;
  // Of two equal ones the artist's own is better than somebody's upload.
  if (isUploader) best *= 0.97;
  return mismatched ? best * 0.6 : best;
}

export function bestMatches<T extends Comparable>(
  wanted: Comparable,
  candidates: T[],
  limit = 3,
): { track: T; score: number }[] {
  return candidates
    .map((track) => ({ track, score: matchScore(wanted, track) }))
    .filter(({ score }) => score >= MATCH_THRESHOLD)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

interface Reading {
  title: string;
  artists: string[];
}

/** How a row can be understood: uploads are often called "Artist - Title". */
function readingsOf(track: Track): Reading[] {
  const versions = versionsOf(track.title).join();
  const read = (title: string, artist: string) => ({
    title: `${artistKey(coreTitle(title))}|${versions}`,
    artists: splitArtists(artist),
  });
  const readings = [read(track.title, track.artist)];
  const [, artist, title] = CATALOGS.has(track.source) ? [] : (DASH.exec(track.title) ?? []);
  if (artist && title) readings.push(read(title, artist));
  return readings;
}

/** For two songs of one name: whether one row is enough for both. */
function isSameRecording(a: readonly string[], b: readonly string[], difference: number): boolean {
  if (difference <= 3_500) return a.some((name) => b.some((other) => likeness(name, other) >= 0.8));
  // The sound of a video clip is a little longer than the song. Other edits differ more.
  return difference <= 30_000 && likeness(a[0] ?? '', b[0] ?? '') >= 0.9;
}

/**
 * Folds results of several services into one list without duplicates.
 * `previous` keeps its order and stays on top, so rows never jump around while
 * slower services are still answering.
 */
export function mergeTracks(
  previous: readonly MergedTrack[],
  incoming: readonly Track[],
  /** Tells which row each incoming track has become. */
  onPlaced?: (row: number, position: number) => void,
): MergedTrack[] {
  const merged = previous.slice();
  const byTitle = new Map<string, { index: number; artists: string[] }[]>();
  const remember = (index: number, readings: readonly Reading[]) => {
    for (const { title, artists } of readings) {
      const rows = byTitle.get(title);
      if (rows) rows.push({ index, artists });
      else byTitle.set(title, [{ index, artists }]);
    }
  };
  const find = (track: Track, readings: readonly Reading[]): number | undefined => {
    for (const { title, artists } of readings) {
      const same = byTitle.get(title)?.find((row) => {
        const length = merged[row.index]?.durationMs;
        const difference = length && track.durationMs ? Math.abs(length - track.durationMs) : 0;
        return isSameRecording(row.artists, artists, difference);
      });
      if (same) return same.index;
    }
    return undefined;
  };
  merged.forEach((track, index) => remember(index, readingsOf(track)));

  incoming.forEach((track, position) => {
    const readings = readingsOf(track);
    const index = find(track, readings);
    const existing = index === undefined ? undefined : merged[index];
    if (index === undefined || !existing) {
      remember(merged.length, readings);
      merged.push({ ...track, foundOn: [track.source] });
      onPlaced?.(merged.length - 1, position);
      return;
    }
    onPlaced?.(index, position);
    merged[index] = {
      ...existing,
      album: existing.album ?? track.album,
      artworkUrl: existing.artworkUrl ?? track.artworkUrl,
      durationMs: existing.durationMs || track.durationMs,
      plays: Math.max(existing.plays ?? 0, track.plays ?? 0) || undefined,
      foundOn: existing.foundOn.includes(track.source)
        ? existing.foundOn
        : [...existing.foundOn, track.source],
    };
  });
  return merged;
}

export interface Answer {
  tracks: readonly Track[];
  /** How much the opinion of this service is worth. */
  weight: number;
}

/**
 * One list out of several. What many services put near the top goes first: the services
 * know what is popular, and together they are wrong less often than any one of them.
 * The greater `head` is, the less the place in a list means.
 */
export function blendTracks(
  answers: readonly Answer[],
  { head = 3, rate = () => 1 }: { head?: number; rate?: (track: MergedTrack) => number } = {},
): MergedTrack[] {
  let merged: MergedTrack[] = [];
  const scores: number[] = [];
  for (const { tracks, weight } of answers) {
    const counted = new Set<number>();
    merged = mergeTracks(merged, tracks, (row, position) => {
      if (counted.has(row)) return;
      counted.add(row);
      scores[row] = (scores[row] ?? 0) + weight / (position + head);
    });
  }
  return merged
    .map((track, row) => ({ track, score: (scores[row] ?? 0) * rate(track) }))
    .sort((a, b) => b.score - a.score)
    .map(({ track }) => track);
}

/** One spelling for letters that sound alike: "MACAN" is found by "макан", "Viktor Tsoi" by "Виктор Цой". */
function spokenWords(text: string): string[] {
  return normalize(text)
    .replace(/ts|ck|[cq]/g, 'k')
    .replace(/w/g, 'v')
    .replace(/[yj]/g, 'i')
    .replace(/x/g, 'ks')
    .replace(/(\p{L})\1+/gu, '$1')
    .replace(/(\p{L}{2})e\b/gu, '$1')
    .split(' ')
    .filter(Boolean);
}

/** "macan" and "МАКАН" are the same name, "mac" is not. */
export function isNamedLike(query: string, name: string | undefined): boolean {
  return name !== undefined && artistKey(query) === artistKey(name);
}

export const artistKey = remembering((name) => spokenWords(name).join(' '));

/** What a song is called, whatever has been done to it: "Numb (Live)" and "Numb - slowed" are "numb". */
export const songName = remembering((title) => {
  const plain = normalize(title.replace(/[([{][^)\]}]*[)\]}]/g, ' '));
  return coreTitle(plain).replace(VERSION_WORDS, ' ').replace(/\s+/g, ' ').trim() || normalize(title);
});

/**
 * Whether a listener would say "this one again": another upload, a remix, a cover, a mash-up.
 * Takes results of `songName`. Cheap on purpose: whole queues are compared.
 */
export function isSameSong(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return (short.length >= 8 || short.includes(' ')) && ` ${long} `.includes(` ${short} `);
}

/** Song names that may hide in the title of a mash-up: "не виновен x snd" was made of "не виновен". */
export function namesInside(title: string): string[] {
  return title
    .replace(/[([{][^)\]}]*[)\]}]/g, ' ')
    .split(/\s+[xх×+|/]\s+|\s*[-–—|]\s+/i)
    .map((part) => part.trim())
    .filter((part) => songName(part).length >= 4);
}

type Named = Pick<Track, 'title' | 'artist'>;

function fits(query: string): (track: Named) => boolean {
  const wanted = spokenWords(query);
  return ({ artist, title }) => {
    const words = spokenWords(`${artist} ${title}`);
    // The last word may not be typed to the end yet.
    const hits = wanted.filter((part) => words.some((word) => word.startsWith(part))).length;
    return hits >= wanted.length * 0.75;
  };
}

/** Separates what fits the query from what does not. */
export function sortOut<T extends Named>(query: string, tracks: readonly T[]): { good: T[]; rest: T[] } {
  const isGood = fits(query);
  const good: T[] = [];
  const rest: T[] = [];
  for (const track of tracks) (isGood(track) ? good : rest).push(track);
  return { good, rest };
}

/** So many words may be a line of a song, and then its name says nothing about whether it fits. */
export function mayBeLine(query: string): boolean {
  return spokenWords(query).length >= 4 && versionsOf(query).length === 0;
}

/** Whether a song was found by its words: its name does not explain the answer. */
export function isFoundByLyrics(query: string, track: Named | undefined): boolean {
  return track !== undefined && mayBeLine(query) && !fits(query)(track);
}

/**
 * Puts what fits the query above what does not, the best known first. Fame is asked only
 * about what fits: a world hit is no answer to a question about something else.
 */
export function rankByQuery<T extends Named>(
  query: string,
  tracks: readonly T[],
  fame?: (track: T) => number,
): T[] {
  const { good, rest } = sortOut(query, tracks);
  if (fame) good.sort((a, b) => fame(b) - fame(a));
  return [...good, ...rest];
}
