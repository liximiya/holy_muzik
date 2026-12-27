# Как добавить свой источник музыки

Источник музыки описывается одним классом. Он ищет музыку на сервисе и, если возможно, отдаёт звук. Поиск, плеер, загрузки и импорт работают с ним через интерфейс `IMusicProvider`.

Подойдёт любой сервис, который отвечает без ключа и регистрации.

## 1. Имя источника

В `src/providers/types.ts` добавьте имя в `StreamSourceId` (сервис отдаёт звук) или в `CatalogSourceId` (только каталог):

```ts
export type StreamSourceId = 'youtube' | 'soundcloud' | 'audius' | 'bandcamp';
```

## 2. Класс

Обязателен только поиск.

```ts
// src/providers/BandcampProvider.ts
import { getJson } from '@/lib/http';
import { at, list, num, str } from '@/lib/json';

import { trackId, type AudioStream, type IMusicProvider, type RequestOptions, type Track } from './types';

export class BandcampProvider implements IMusicProvider {
  readonly id = 'bandcamp';
  readonly name = 'Bandcamp';

  async searchTracks(query: string, { limit = 20, signal }: RequestOptions = {}): Promise<Track[]> {
    const json = await getJson(this.id, `https://…?q=${encodeURIComponent(query)}`, { signal });
    return list(at(json, 'results')).slice(0, limit).flatMap((row) => {
      const sourceId = str(at(row, 'id'));
      const title = str(at(row, 'title'));
      const artist = str(at(row, 'artist'));
      if (!sourceId || !title || !artist) return [];
      return {
        id: trackId(this.id, sourceId),
        source: this.id,
        sourceId,
        title,
        artist,
        durationMs: (num(at(row, 'duration')) ?? 0) * 1000,
        artworkUrl: str(at(row, 'cover')),
      };
    });
  }

  // Только если сервис отдаёт звук.
  async *getStreams(track: Track): AsyncGenerator<AudioStream, void, void> {
    yield { url: `https://…/${track.sourceId}.mp3`, kind: 'progressive', mimeType: 'audio/mpeg', formatKey: 'mp3' };
  }
}
```

Правила:

- Ответ сервиса разбирайте через `at`, `list`, `str`, `num` из `src/lib/json.ts`. Они возвращают `undefined`, если поля нет или оно другого типа, и приложение не падает, когда сервис меняет формат.
- Запросы делайте через `src/lib/http.ts`. Там таймауты, отмена и ошибки `ProviderError`.
- `getStreams` возвращает генератор. Первым отдавайте лучший вариант, потом запасные. Следующий запрашивается, только если предыдущий не заиграл. Когда варианты кончились, бросьте `ProviderError('unavailable', …)`.
- `formatKey` различает кодировки, чтобы в кеше не смешивались части разных файлов.
- `durationMs` нужен для поиска замены: по артисту, названию и длительности ±3 секунды ищется та же запись на других сервисах. Если её нет, играет та же песня другой длины.
- `plays` заполните, если сервис сообщает число прослушиваний. Оно влияет на порядок в поиске.

## 3. Регистрация

Одна строка в `src/providers/registry.ts`:

```ts
export const providers: readonly IMusicProvider[] = [
  youtube,
  new SoundCloudProvider(),
  new BandcampProvider(),
  // …
];
```

В этом порядке ищется замена, если звук не нашёлся. Чтобы источник участвовал в общем поиске, добавьте его имя в `SEARCHABLE` там же.

## 4. Необязательные возможности

| Метод | Что даёт |
| --- | --- |
| `getStreams` | звук; без него трек сыграет с другого сервиса |
| `parseLink` | открытие ссылок сервиса: из буфера, из поиска, из меню «Поделиться» |
| `getTrack` | открытие ссылки на песню |
| `getArtwork` | обложка песни, если сервис не отдаёт её в списках |
| `getCollection` | плейлисты, альбомы, артисты, чарты |
| `searchCollections` | альбомы, артисты и плейлисты в поиске |
| `getArtist` | страница артиста: песни, релизы, плейлисты, похожие |
| `getRadio` | «похожее», автопродолжение и «Мой поток» |
| `getSimilarArtists`, `getHits`, `getLatest` | «Открытия недели» и миксы дня: кто на кого похож, что у артиста слушают чаще всего и что он выпустил недавно |
| `getFavourites` | перенос любимых песен по ссылке на профиль или по имени |
| `findListeners` | поиск своего профиля по имени при переносе |

Добавьте источник в нужные списки:

- `CATALOGS` и `ARTIST_CATALOGS` в `src/services/search.ts`: альбомы, плейлисты и артисты в поиске;
- `findArtist` в `src/services/artists.ts`: страница артиста по имени, её же используют «Открытия недели» и миксы;
- `ADVISERS` в `src/services/player/similar.ts`: похожие песни и вес каждого сервиса. О своих песнях сервис спрашивают и без этого;
- `OPEN_PROFILES` в `src/services/import/favourites.ts`: перенос любимых песен.

## 5. Как используется ответ

**Поиск.** `SourceResolver.search` спрашивает все сервисы сразу и ждёт основные не дольше секунды, а для строчки из песни не дольше двух. Ответы объединяются с весами из `AUTHORITY`. Выше стоят песни, которые нашли несколько сервисов и которые чаще слушают. Поздние ответы добавляются в конец списка. Одинаковые песни с разных сервисов объединяются в одну строку (`src/providers/matching.ts`).

**Строчка из песни.** Если запрос похож на слова песни, а не на название, больший вес получают сервисы из `READ_LYRICS`, которые ищут внутри текстов. Если ваш сервис это умеет, добавьте его туда.

**Похожее.** Ответы `getRadio` разных сервисов объединяются в `mixRadio`. Он не ставит подряд одного артиста, убирает другие версии той же песни и учитывает, что пользователь включал, дослушивал и пропускал.

**Тексты.** Библиотеки перечислены в `src/services/lyrics/libraries.ts` в порядке опроса. Каждая из них описана функцией, которая получает песню и возвращает слова. Время строк потом уточняется по самой записи (`src/services/lyrics/hear.ts`), подробнее в [scripts/ear](../scripts/ear/README.md).

## 6. Проверка

Добавьте источник в `tests/live/catalogs.test.ts` и запустите тесты, которые обращаются к настоящим сервисам:

```bash
npm run test:live
```

## DRM

Источники, которые обходят DRM, не принимаются. Из Spotify, Apple Music, Deezer и Яндекс Музыки берутся только поиск, обложки и списки песен.
