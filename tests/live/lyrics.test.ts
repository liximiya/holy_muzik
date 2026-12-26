import { describe, expect, it } from 'vitest';

import { normalize } from '@/providers/matching';
import { AppleMusicProvider } from '@/providers/AppleMusicProvider';
import { SourceResolver } from '@/providers/SourceResolver';
import { YandexMusicProvider } from '@/providers/YandexMusicProvider';

/** People remember a line and not the name. Each is typed the way they would type it. */
const LINES: [line: string, song: string][] = [
  ['is this the real life is this just fantasy', 'bohemian rhapsody'],
  ['группа крови на рукаве мой порядковый номер', 'gruppa krovi'],
  ['я свободен словно птица в небесах', 'ya svoboden'],
  ['и лампа не горит и врут календари', 'romans'],
  ['знаешь ли ты вдоль ночных дорог', 'znaesh li ty'],
  ['мы могли бы служить в разведке', 'metro'],
  ['cause baby youre a firework', 'firework'],
  ['hello from the other side i must have called', 'hello'],
];

describe('search by a line of a song', () => {
  const resolver = new SourceResolver({ providers: [new YandexMusicProvider(), new AppleMusicProvider()] });
  it.each(LINES)('%s', async (line, song) => {
    const { tracks } = await resolver.search(line, ['yandex', 'apple'], () => undefined);
    const top = tracks.slice(0, 5).map(({ artist, title }) => `${artist} - ${title}`);
    expect(normalize(tracks[0]?.title ?? ''), top.join('\n')).toContain(song);
  });
});
