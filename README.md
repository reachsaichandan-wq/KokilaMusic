# KokilaMusic

An unofficial YouTube Music client for Android and iPhone, built with Expo SDK 58 by [Sai](https://github.com/reachsaichandan-wq). There is no server of its own: the app talks straight to YouTube Music and to the services you turn on in Settings.

## Download

Builds are published on the [Releases](https://github.com/reachsaichandan-wq/KokilaMusic/releases) page:

- **Android:** install the `.apk`.
- **iPhone:** sideload the unsigned `.ipa` with AltStore or SideStore.

Fixes arrive as over-the-air updates; the app shows a banner when one is ready.

## Run it

The app uses native modules (background audio, picture-in-picture, the WebKit cookie reader for sign-in), so it needs a **development build**. Expo Go will not work.

```powershell
npm install
```

```powershell
npx eas-cli@latest build --profile development --platform android
```

Install the build, then start the dev server:

```powershell
npx expo start --dev-client
```

## Where things live

| Area | Files |
| --- | --- |
| YouTube Music (browse, search, streams) | `src/lib/yt/client.ts`, `normalize.ts`, `evaluator.tsx` |
| Playback queue, lock screen, SponsorBlock skip, scrobbles | `src/lib/player.ts` |
| Music videos, mini player, picture-in-picture | `src/components/video-overlay.tsx`, `src/lib/video.ts` |
| Local library, playlists, history, stats, backup | `src/lib/db.ts` (SQLite) |
| Lyrics (LRCLIB, YouTube) | `src/lib/lyrics.ts` |
| SponsorBlock, Return YouTube Dislike, Last.fm, AI | `src/lib/services.ts` |
| Listen Together | `src/lib/together.ts`, `src/components/together-bridge.tsx` |
| Downloads | `src/lib/downloads.ts` |
| Launch animation | `src/components/launch-splash.tsx`, `scripts/fit-splash-note.py` |
| Screens | `src/app/` |

## Builds and updates

```powershell
npx eas-cli build -p android --profile production
```

```powershell
npx eas-cli build -p ios --profile sideload
```

```powershell
npx eas-cli update --channel production --platform android --message "..."
```

## Checks

```powershell
npx tsc --noEmit
```

```powershell
npx expo lint
```

## License

GPL-3.0, see `LICENSE`. Not affiliated with Google or YouTube.
