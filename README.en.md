<div align="center">

<img src="assets/icon.png" width="112" alt="">

# Holy

An open-source music player for Android and Android TV.
Searches several services at once, shows lyrics, plays offline. No account needed, no ads.

[Download APK](../../releases/latest) · [Русский](README.md) · [Add your own source](docs/providers.md)

</div>

<!-- screenshots -->

## What it does

- Searches YouTube Music, SoundCloud, Yandex Music, Deezer, Apple Music, Audius and the files on your phone at once. You can also search by a line from a song.
- If a service has no audio, the same recording is looked up on other services.
- Recommendations based on your likes and listening: weekly finds, daily mixes, "My stream". Any song or artist can be excluded.
- Playlists by mood, genre and decade.
- Artist pages with songs, albums, singles and similar artists.
- Lyrics with line highlighting. Tap a line to jump to it. Line timing is adjusted to the recording, including sped up and slowed versions.
- Downloads of songs, albums and playlists with lyrics and covers.
- Playlist import by link from Spotify, YouTube Music, SoundCloud, Deezer, Apple Music and Yandex Music. Liked songs can be imported from Spotify, SoundCloud, Deezer and Yandex Music. Lists and files work too: CSV, M3U, the Spotify data archive.
- Your own playlists: cover, order of songs, merging two into one.
- Music on the phone: edit the title, artist and cover, hide or delete a file.
- Notification with like and repeat, lock screen, headphone buttons, sleep timer, volume levelling, two widgets.
- Remote control on Android TV. Import from other players works only on a phone.
- English and Russian, tablets and landscape mode.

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

The app does not bypass DRM. Only search, covers and track lists are taken from Spotify, Apple Music, Deezer and Yandex Music.

The app uses the same public addresses as the websites of these services. They are not official APIs and may change. When that happens, the app needs an update. Any service can be turned off in the settings.

Likes, history and playlists are stored only on the phone. Network requests go to the services, to the lyrics libraries (LRCLIB, NetEase) and to GitHub to check for a new version.

## Install

Download the APK from [Releases](../../releases/latest). Android 7.0 or newer is required.

- `arm64-v8a`: almost any phone
- `armeabi-v7a`: TVs, TV boxes, old phones
- `universal`: works everywhere but is larger

## Build it yourself

You need Node.js 20+, JDK 17 and the Android SDK (it comes with [Android Studio](https://developer.android.com/studio)). No keys or `.env` file are needed.

```bash
git clone https://github.com/liximiya/holy_muzik.git
cd holy_muzik
npm install
npx expo prebuild --platform android
npx expo run:android                      # for development
npx expo run:android --variant release    # a fast build for your phone
```

The app does not run in Expo Go because it uses its own native module.

On Windows keep the project in a folder with a short path such as `C:\dev\holy_muzik`. The build fails with paths over 260 characters.

`./gradlew assembleRelease -PholySplitApk=true` in `android` makes a separate APK for each processor. To sign with your own key put `holyKeystoreFile`, `holyKeystorePassword`, `holyKeyAlias` and `holyKeyPassword` into `~/.gradle/gradle.properties`, never into the repository.

## How it works

- `src/app`: screens (Expo Router)
- `src/components`: parts of the screens
- `src/providers`: music sources and `SourceResolver`, which merges search results and finds replacements
- `src/services`: queue, recommendations, lyrics, downloads, import
- `src/store`: state (zustand)
- `src/db`: database (SQLite and Drizzle)
- `modules/holy-player`: native module in Kotlin and Media3 with audio, downloads, notification and widgets

The audio address is requested right before a song starts. `SourceResolver` tries the service the song came from, then earlier matches, then searches the other services. If one option does not play, the next one is used.

Music plays in native code, so JavaScript does not run in the background. Songs load in three-minute parts, and played songs are read from disk. On slow phones the blur and some animations are off.

## Contributing

```bash
npm run check       # types, linter, tests
npm run test:live   # checks the services over the real network
```

See [docs/providers.md](docs/providers.md) (in Russian) for how to add a music source.

## License

[MIT](LICENSE). Rights to the music belong to its authors, service names belong to their owners. The project is not affiliated with them.
