# Как добавить свой источник музыки

Источник — это один класс, который умеет искать музыку на каком-то сервисе и, если сервис это позволяет, отдавать звук. Остальное приложение про конкретные сервисы ничего не знает: поиск, плеер, загрузки и импорт работают через общий интерфейс `IMusicProvider`.

Подойдёт всё, что отвечает без ключа и регистрации: Bandcamp, Jamendo, Navidrome, радио, личный сервер.

## 1. Имя источника

В `src/providers/types.ts` добавьте имя в `StreamSourceId` (сервис отдаёт звук) или в `CatalogSourceId` (только каталог):

```ts
export type StreamSourceId = 'youtube' | 'soundcloud' | 'audius' | 'bandcamp';
```

## 2. Класс

Обязателен только поиск. Всё, чего сервис не умеет, можно не писать.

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

Несколько правил:

- **Чужому ответу не верим.** `at`, `list`, `str`, `num` из `src/lib/json.ts` возвращают `undefined`, если поля нет или оно другого типа. Сервис поменял формат — в списке станет меньше строк, но приложение не упадёт.
- **Запросы только через `src/lib/http.ts`.** Там таймауты, отмена и общие ошибки `ProviderError`.
- **`getStreams` — генератор.** Первым отдавайте лучший вариант, следующими запасные. Второй запросят, только если первый не заиграл. Когда варианты кончились, бросьте `ProviderError('unavailable', …)`.
- **`formatKey`** отличает кодировки друг от друга, чтобы в кеше не смешались куски разных файлов.
- **`durationMs`** важен: по артисту, названию и длительности ±3 секунды ищется та же запись на других сервисах. Если её нет нигде (так бывает с концертными), сыграет та же песня другой длины.
- **`plays`** заполните, если сервис сообщает число прослушиваний: известная песня встанет выше тёзки.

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

Чтобы ответ дошёл до экрана, добавьте источник в список рядом с теми, кто уже спрашивается:

- `CATALOGS` и `ARTIST_CATALOGS` в `src/services/search.ts` — альбомы, плейлисты и артисты в поиске;
- `findArtist` в `src/services/artists.ts` — где по имени ищется страница артиста; туда же обращаются «Открытия недели» и миксы;
- `ADVISERS` в `src/services/player/similar.ts` — чьи советы о похожем учитываются и с каким весом. О своих песнях сервис спрашивают и без этого;
- `OPEN_PROFILES` в `src/services/import/favourites.ts` — откуда переносятся любимые песни.

## 5. Что происходит с ответом дальше

**Поиск.** `SourceResolver.search` спрашивает все сервисы сразу и ждёт самых сведущих, но не дольше секунды (если запрос похож на строчку из песни, то двух). Ответы смешиваются с весами из `AUTHORITY`: выше стоит то, на чём сошлись несколько сервисов и что чаще слушают. Опоздавшие ответы добавляются ниже, чтобы строки не прыгали под пальцем. Одна и та же песня с разных сервисов становится одной строкой (`src/providers/matching.ts`).

**Строчка из песни.** Если запрос похож на слова песни, а не на название, первыми верят сервисам из `READ_LYRICS`: они ищут внутри текстов. Умеет ваш сервис — добавьте его туда.

**Похожее.** Ответы `getRadio` разных сервисов смешиваются в `mixRadio`. Он не ставит подряд одного артиста, не возвращает ту же песню в другой обработке и помнит вкус: что вы включали сами, что дослушали, а что пропустили.

**Тексты.** Библиотеки слов перечислены в `src/services/lyrics/libraries.ts`. Каждая из них — функция: получает песню, возвращает слова; первой спрашивают ту, что стоит выше. Дальше приложение прослушивает саму песню, спрашивает остальные библиотеки и ставит каждую строку туда, где вступает голос (`src/services/lyrics/hear.ts`). Как устроен этот слух, рассказано в [scripts/ear](../scripts/ear/README.md).

## 6. Проверка

Добавьте источник в `tests/live/catalogs.test.ts` и запустите живые тесты, они ходят в настоящую сеть:

```bash
npm run test:live
```

## Чего здесь не будет

Обхода DRM. Spotify, Apple Music, Deezer и Яндекс Музыка используются как каталоги: оттуда берутся поиск, обложки и списки песен, а звук ищется на открытых площадках.
