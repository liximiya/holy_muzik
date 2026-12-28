<div align="center">

<img src="docs/images/icon.webp" width="120" alt="">

# Holy

**A music player for your phone, TV and computer**<br>
Searches several services at once, shows lyrics, plays offline.<br>
No account needed. No ads.

<h3><a href="https://github.com/liximiya/holy_muzik/releases/latest">Download</a> <a>·</a> <a href="https://github.com/liximiya/holy_muzik/blob/main/README.md">Russian docs</a></h3>

<br>

<img src="docs/images/tv-tour.webp" width="100%">

</div>

## What it does

**Finds**
- Searches YouTube Music, SoundCloud, Yandex Music, Deezer, Apple Music, Audius and the files on your phone at once.
- Finds a song by a line from it if you forgot the title.
- If a service has no audio, finds the same recording on another one.

**Suggests**
- "My stream", "Finds of the week" and daily mixes based on your likes and listening.
- Playlists by mood, genre and decade.
- Any song or artist can be excluded from recommendations.

**Shows lyrics**
- The current line is highlighted, and a tap on any line jumps to it.
- Line timing is adjusted to the recording, even if it is sped up or slowed down.

**Plays offline**
- Downloads songs, albums and playlists with lyrics and covers.
- Plays music stored on the phone. You can change the title, artist and cover of a file.

**Brings your music over**
- Playlists by link from Spotify, YouTube Music, SoundCloud, Deezer, Apple Music and Yandex Music.
- Liked songs from Spotify, SoundCloud, Deezer and Yandex Music.
- Lists and files: CSV, M3U, the Spotify data archive.

**Syncs your devices**
- The phone links to a TV or a computer with a code when they are on the same network.
- Likes and playlists become the same, and downloaded songs are copied from the phone.
- After that it keeps itself up to date. What you deleted does not come back.

**On a computer**
- Hotkeys, media keys, a tray icon and a mini player.
- Shows in Discord what is playing. This can be turned off.

**And the rest**
- Your own playlists: cover, order of songs, merging two into one.
- Notification with like and repeat, lock screen, headphone buttons, two widgets.
- Sleep timer and volume levelling.
- Updates itself. Automatic updates can be turned off in the settings.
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

Likes, history and playlists are stored only on your devices. Sync goes directly over your home network, without a server. Internet requests go to the services, to the lyrics libraries (LRCLIB, NetEase) and to GitHub to check for a new version.

## Install

1. Open the [latest release](../../releases/latest).
2. Download the file for your device:

| File | For |
| --- | --- |
| `Holy-Setup….exe` | a Windows computer |
| `arm64-v8a.apk` | almost any phone |
| `armeabi-v7a.apk` | TVs, TV boxes, old phones |
| `universal.apk` | any phone or TV, but larger |

3. Open the downloaded file on the device.

Android 7.0 or newer is required, or 64-bit Windows 10 or 11 on a computer.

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

<details>
<summary>The computer version</summary>

After `npm install` in the root of the project:

```bash
cd desktop
npm install
npm run bundle       # build the pages
npm start            # run
npm run installer    # build the installer into desktop/release
```

</details>

<details>
<summary>Building for Android on Windows</summary>

Keep the project in a folder with a short path such as `C:\dev\holy_muzik`. The build fails with paths over 260 characters.

</details>

<details>
<summary>A separate APK for each processor and your own signature</summary>

```bash
cd android
./gradlew assembleRelease -PholySplitApk=true
```

Without any setup the build is signed with the debug key. To sign with your own, put `holyKeystoreFile`, `holyKeystorePassword`, `holyKeyAlias` and `holyKeyPassword` into `~/.gradle/gradle.properties`, never into the repository.

</details>

<details>
<summary><b>How it works inside</b></summary>

- `src/app`: screens (Expo Router)
- `src/components`: parts of the screens
- `src/providers`: music sources and `SourceResolver`, which merges search results and finds replacements
- `src/services`: queue, recommendations, lyrics, downloads, import
- `src/store`: state (zustand)
- `src/db`: database (SQLite and Drizzle)
- `modules/holy-player`: native module in Kotlin and Media3 with audio, downloads, notification and widgets
- `desktop`: the Windows version on Electron. The screens are the same, audio and files are its own

The audio address is requested right before a song starts. `SourceResolver` tries the service the song came from, then earlier matches, then searches the other services. If one option does not play, the next one is used.

Music plays in native code, so JavaScript does not run in the background. Songs load in three-minute parts, and played songs are read from disk. On slow phones the blur and some animations are off.

</details>

## Contributing

```bash
npm run check       # types, linter, tests
npm run test:live   # checks the services over the real network
```

See [docs/providers.md](docs/providers.md) (in Russian) for how to add a music source.

## License

[MIT](LICENSE).
