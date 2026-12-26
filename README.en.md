<div align="center">

<img src="assets/icon.png" width="112" alt="">

# Holy

An open-source music player for Android.
One search over every service, lyrics that follow the song, music without internet. No accounts, no keys, no ads.

[Download APK](https://github.com/liximiya/holy_muzik/releases/latest) · [Русский](README.md) · [Add your own source](docs/providers.md)

</div>

<!-- screenshots -->

## What it does

- **Searches everywhere at once.** YouTube Music, SoundCloud, Yandex Music, Deezer, Apple Music, Audius and the files on your phone in one query. The best known song comes first, duplicates are merged into one row. Forgot the title? Type a line from the song, or select one in any app and tap Share → Holy.
- **Plays what it finds.** If a service has no open audio or does not answer, the same recording is looked up elsewhere by artist, title and duration ±3 seconds.
- **My stream.** Endless music that grows out of your likes and the songs you listen to the end, and remembers the ones you skip. When an ordinary queue ends, similar songs follow by themselves.
- **Moods, genres, decades.** From "Sad" and "Driving" to phonk and the nineties: one tap starts a fresh mix of the best playlists.
- **Artist pages.** Songs, albums and singles, playlists, appearances, similar artists.
- **Lyrics.** Lines light up as they are sung; tap a line to jump to it. The words come from the open library [LRCLIB](https://lrclib.net), and what it lacks from YouTube Music.
- **Offline.** Songs, albums and playlists are downloaded together with their lyrics and covers.
- **Moving in from other players.** Paste a link to a playlist, album or song, or press "Share → Holy" right in Spotify, YouTube or Shazam. For players without links there are plain lists, CSV and M3U.
- **Music on the phone.** Your own files play next to everything else and go into the same playlists.
- **Fits into the system.** Like and repeat in the notification, lock screen, two widgets, headphone buttons, pause on calls, sleep timer, volume levelling.
- **Lit by the cover.** The screen is black and all the colour comes from the artwork. A song without a cover gets its own ring of light.
- **Adapts** to a small phone, a tablet and a turned screen. English and Russian.

## Where the music comes from

| Service | Search | Playlists and links | Audio |
| --- | :---: | :---: | :---: |
| YouTube Music | ✓ | ✓ | ✓ |
| SoundCloud | ✓ | ✓ | ✓ |
| Audius | ✓ | ✓ | ✓ |
| Files on the phone | ✓ | | ✓ |
| Yandex Music | ✓ | ✓ | from other services |
| Deezer | ✓ | ✓ | from other services |
| Apple Music | ✓ | ✓ | from other services |
| Spotify | no, needs an account | ✓, up to 100 songs | from other services |

The app does not break DRM. Spotify, Apple Music, Deezer and Yandex Music are used as catalogs: for search, covers and track lists.

The services are asked through the same public addresses their own websites use. These are not official APIs and may change; when they do, the app needs an update. Any service can be switched off in the settings.

The app collects nothing about you: likes, history and playlists stay on the phone. Only requests to the services themselves, to LRCLIB for lyrics and to GitHub for the number of the latest version leave it.

## Install

Get the APK from [Releases](https://github.com/liximiya/holy_muzik/releases/latest). Most phones need `arm64-v8a`; if unsure, take `universal`. Android 7.0 or newer.

## Build it yourself

You need Node.js 20+, JDK 17 and the Android SDK ([Android Studio](https://developer.android.com/studio) is the easiest way). No keys, no `.env` files.

```bash
git clone https://github.com/liximiya/holy_muzik.git
cd holy_muzik
npm install
npx expo prebuild --platform android
npx expo run:android                      # for development
npx expo run:android --variant release    # a fast build for your phone
```

Expo Go will not work: the app has its own native player.

On Windows keep the project in a folder with a short path such as `C:\dev\holy_muzik`; Android tools dislike paths over 260 characters.

`./gradlew assembleRelease -PholySplitApk=true` in `android` makes a separate APK for each processor. To sign with your own key put `holyKeystoreFile`, `holyKeystorePassword`, `holyKeyAlias` and `holyKeyPassword` into `~/.gradle/gradle.properties`, never into the repository.

## How it works

- `src/app` screens (Expo Router)
- `src/components` what they are made of: `player`, `dock` (mini player and tabs), `home`, `search`, `library`, `ui`
- `src/providers` music sources and `SourceResolver`, which merges results and finds replacements
- `src/services` player, stream, lyrics, downloads, import
- `src/store` state (zustand), `src/db` database (SQLite + Drizzle)
- `modules/holy-player` the native module in Kotlin, on Media3: sound, downloads, notification, widgets, light

The player asks for a song's audio only when it is about to play. `SourceResolver` tries the song's own service, then what was found before, then searches the rest. If a stream does not play, the next option follows without stopping the music.

## Slow phones

- Music plays entirely in native code while JavaScript sleeps.
- Songs load in three-minute portions, so the radio rests in between.
- Played songs are replayed from disk.
- The backdrop is blurred once per song, not in every frame.
- The light around the button is drawn only while it is visible and music plays; on slow phones it is painted in advance and merely breathes.
- Progress is updated twice a second and only on screen.
- Real blur switches itself on only on powerful phones with Android 12 or newer.
- In the background the app frees its memory by itself, so that the system does not stop the music.

## Contributing

```bash
npm run check       # types, linter, tests
npm run test:live   # checks the services over the real network
```

A new source is the easiest way to start: one class and one line, [here is the guide](docs/providers.md) (in Russian).

## License

[MIT](LICENSE). Made for personal use. Rights to the music belong to its authors, service names belong to their owners, with whom this project is not affiliated.
