<div align="center">

<img src="assets/icon.png" width="112" alt="">

# Holy

An open-source music player for Android.
One search over every service, lyrics that follow the song, music without internet. No accounts, no keys, no ads.

[Download APK](../../releases/latest) · [Русский](README.md) · [Add your own source](docs/providers.md)

</div>

<!-- screenshots -->

## What it does

- **Searches everywhere at once.** YouTube Music, SoundCloud, Yandex Music, Deezer, Apple Music, Audius and the files on your phone in one query. The best known song comes first, duplicates are merged into one row. Forgot the title? Type a line from the song, or select one in any app and tap Share → Holy.
- **Plays what it finds.** If a service has no open audio or does not answer, the same recording is looked up elsewhere by artist, title and duration ±3 seconds.
- **Learns your taste.** The app notices what you like, listen to the end, search for and skip, and makes out of it:
  - "Finds of the week": 30 songs you have not heard yet, every Monday;
  - daily mixes: up to six, each around its own part of your music;
  - "My stream": endless music that turns after your skips and likes;
  - suggestions under every playlist of yours.

  Tired of a song or an artist? "Do not suggest", and they are gone. All of it is worked out on the phone itself.
- **Moods, genres, decades.** From "Sad" and "Driving" to phonk and the nineties: one tap starts a fresh mix of the best playlists.
- **Artist pages.** Songs, albums and singles, playlists, appearances, similar artists.
- **Lyrics.** Lines light up as they are sung; tap a line to jump to it. The app listens to the song itself and puts the lines where the voice comes in, so they fit sped up and slowed versions too. The words come from YouTube Music, [LRCLIB](https://lrclib.net) and NetEase.
- **Offline.** Songs, albums and playlists are downloaded together with their lyrics and covers. If the connection is lost on the way, the music goes on with what is downloaded.
- **Moving in from other players.** Paste a link to a playlist, album or song, or press "Share → Holy" right in Spotify, YouTube or Shazam. Liked songs move over from SoundCloud, Deezer, Yandex Music and Spotify. For players without links there are plain lists and files: CSV, M3U, the archive with your data from Spotify.
- **Library.** Your own playlists with any cover and any order, and two playlists can be joined into one. A long press selects several songs at once: for the queue, a playlist, your likes or downloads.
- **Music on the phone.** Your own files play next to everything else and go into the same playlists. Their names, artists and covers can be corrected, and what you do not need can be hidden from the app or deleted.
- **Fits into the system.** Like and repeat in the notification, lock screen, headphone buttons, pause on calls, sleep timer, volume levelling. Two widgets of any size; on the large one the lines of the song change together with the music.
- **Coloured by the cover.** The artwork melts and flows over the whole screen, and the buttons and panels lie on it like glass.
- **Welcomes you with an intro.** The wings open, the halo lights up, and you fly through it into the app. A tap skips it, and it can be turned off in the settings.
- **Works on a television.** The same APK runs on Android TV: the arrows of the remote do everything, and the lines of the song run beside a large cover. Music is brought over from other players only on a phone.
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
| Spotify | no, needs an account | ✓ | from other services |

The app does not break DRM. Spotify, Apple Music, Deezer and Yandex Music are used as catalogs: for search, covers and track lists.

The services are asked through the same public addresses their own websites use. These are not official APIs and may change; when they do, the app needs an update. Any service can be switched off in the settings.

The app collects nothing about you: likes, history and playlists stay on the phone. Only requests to the services themselves, to the libraries of lyrics and to GitHub for the number of the latest version leave it. Songs are listened to on the phone itself, and no sound is sent anywhere.

## Install

Get the APK from [Releases](../../releases/latest). Most phones need `arm64-v8a`; if unsure, take `universal`. Android 7.0 or newer. A television or a TV box mostly needs `armeabi-v7a`.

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
- The living backdrop is worked out as a picture of a few thousand points, comes to rest without music and is not drawn when nobody sees it.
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
