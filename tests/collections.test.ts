import { describe, expect, it } from 'vitest';

import { blendCollections } from '@/providers/collections';
import type { CollectionKind, CollectionSummary, SourceId } from '@/providers/types';

const make =
  (kind: CollectionKind) =>
  (source: SourceId, title: string, subtitle?: string): CollectionSummary => ({
    source,
    kind,
    sourceId: `${title}-${subtitle}`,
    title,
    subtitle,
  });
const album = make('album');
const playlist = make('playlist');
const artist = make('artist');
const titles = (items: CollectionSummary[]) => items.map(({ title }) => title);

describe('blendCollections', () => {
  it('puts albums of the artist above a karaoke named after them', () => {
    const found = blendCollections('daft punk', [
      [album('yandex', 'Daft Punk', 'La-Le-Lu'), album('yandex', 'TRON: Legacy', 'Daft Punk')],
      [album('deezer', 'Random Access Memories', 'Daft Punk')],
      [album('youtube', 'Random Access Memories', 'Daft Punk · 2013')],
    ]);
    expect(titles(found)).toEqual(['Random Access Memories', 'TRON: Legacy', 'Daft Punk']);
  });

  it('believes the services when the query is a name of an album', () => {
    const found = blendCollections('discovery', [
      [album('yandex', 'Discovery', 'Nobody'), album('yandex', 'Discovery', 'Daft Punk')],
      [album('deezer', 'Discovery', 'Daft Punk'), album('deezer', 'Discovery Channel', 'Someone')],
    ]);
    expect(found.map(({ subtitle }) => subtitle)).toEqual(['Daft Punk', 'Nobody', 'Someone']);
  });

  it('does not mix up playlists of different people', () => {
    const lists = [
      [playlist('youtube', 'Rock', 'Ann'), playlist('youtube', 'Rock', 'Ann')],
      [playlist('deezer', 'Rock', 'Ann')],
    ];
    expect(blendCollections('rock', lists)).toHaveLength(2);
  });

  it('shows an artist once and the one who was asked for first', () => {
    const lists = [
      [artist('yandex', 'Кино Группа'), artist('yandex', 'Кино')],
      [artist('deezer', 'Kino'), artist('deezer', 'Kinoko')],
    ];
    expect(titles(blendCollections('кино', lists))).toEqual(['Кино', 'Кино Группа', 'Kinoko']);
  });
});
