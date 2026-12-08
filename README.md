<div align="center">
  <img src="docs/banner.png" alt="KokilaMusic" width="820">
  <h1>KokilaMusic</h1>
  An open-source YouTube Music client for Android and iPhone.<br>
  No ads, background play, music videos, lyrics, downloads and your year in music.
  <br><br>
  <a href="https://github.com/reachsaichandan-wq/KokilaMusic/releases/latest"><img src="https://img.shields.io/github/v/release/reachsaichandan-wq/KokilaMusic?color=B0103A" alt="Latest release"></a>
  <a href="https://github.com/reachsaichandan-wq/KokilaMusic/releases"><img src="https://img.shields.io/github/downloads/reachsaichandan-wq/KokilaMusic/total?color=B0103A" alt="Downloads"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/reachsaichandan-wq/KokilaMusic?color=555" alt="License"></a>
  <img src="https://img.shields.io/badge/platform-Android%20%7C%20iOS-555" alt="Android and iOS">
  <a href="https://reachsaichandan-wq.github.io/KokilaMusic/"><img src="https://img.shields.io/badge/website-online-B0103A" alt="Website"></a>
  <h4>Download</h4>
  <a href="https://github.com/reachsaichandan-wq/KokilaMusic/releases/latest/download/KokilaMusic-1.0.0.apk"><img src="https://img.shields.io/badge/Android-APK-3DDC84?style=for-the-badge&logo=android&logoColor=white" alt="Download APK"></a>
  <a href="https://github.com/reachsaichandan-wq/KokilaMusic/releases/latest/download/KokilaMusic-1.0.0.ipa"><img src="https://img.shields.io/badge/iPhone-IPA-000000?style=for-the-badge&logo=apple&logoColor=white" alt="Download IPA"></a>
  <br>
  <sub>Android 7.0 or later (one APK for every device) · iOS 16.4 or later (sideload with AltStore, SideStore or Sideloadly)</sub>
  <br><br>
  <a href="https://reachsaichandan-wq.github.io/KokilaMusic/"><b>Website</b></a> · <a href="https://reachsaichandan-wq.github.io/KokilaMusic/install-iphone.html"><b>iPhone install guide (video)</b></a>
</div>

## Features ✨

**Listen**
- All of YouTube Music: home feed, mixes, charts, new releases, moods & genres, podcasts and radio
- No ads, plays in the background and with the screen off
- Lock-screen player and Dynamic Island controls on iPhone, media notification on Android
- Search songs, albums, artists, playlists, videos and podcasts
- Queue with drag to reorder, autoplay of similar songs, shuffle, repeat and a sleep timer
- Three Now Playing styles, with your queue and most played one swipe away
- Volume normalization, playback speed and SponsorBlock to skip non-music parts

**Watch**
- Music videos in HD with quality picker, subtitles, comments and full screen
- Switch any song between audio and its video
- Picture-in-picture and a mini player that stays while you browse

**Lyrics**
- Synced lyrics from LRCLIB and YouTube, in any language, with a timing offset
- Write your own synced lyrics and share lyrics as an image

**Your library**
- Sign in with your YouTube account: liked songs, playlists, albums and artists stay in sync
- Downloads for offline listening
- Listening history, most played and **Wrapped**: your year in music, with a shareable receipt
- Listen Together: rooms that play in sync with friends
- Last.fm scrobbling and Return YouTube Dislike

**App**
- Liquid Glass design, animated launch screen and a welcome tour
- Fixes arrive as over-the-air updates: no reinstall needed

> **Note**
> KokilaMusic depends on YouTube Music, which changes often. If a song fails to play, update the app or try again later, and please [open an issue](https://github.com/reachsaichandan-wq/KokilaMusic/issues) with the log from Settings → App log.

## Screenshots

<p align="center">
  <img src="docs/screenshots/01-home.jpg" width="24%" alt="Free and no ads">
  <img src="docs/screenshots/02-now-playing.jpg" width="24%" alt="Now Playing">
  <img src="docs/screenshots/03-lyrics.jpg" width="24%" alt="Synced lyrics">
  <img src="docs/screenshots/04-dynamic-island-expanded.jpg" width="24%" alt="Dynamic Island">
</p>
<p align="center">
  <img src="docs/screenshots/05-search.jpg" width="24%" alt="Search">
  <img src="docs/screenshots/06-library.jpg" width="24%" alt="Library">
  <img src="docs/screenshots/07-queue.jpg" width="24%" alt="Queue and most played">
  <img src="docs/screenshots/08-mixes.jpg" width="24%" alt="Mixes">
</p>
<p align="center">
  <img src="docs/screenshots/09-charts.jpg" width="24%" alt="Charts">
  <img src="docs/screenshots/10-wrapped.jpg" width="24%" alt="Wrapped">
  <img src="docs/screenshots/11-wrapped-minutes.jpg" width="24%" alt="Minutes listened">
  <img src="docs/screenshots/12-dynamic-island-compact.jpg" width="24%" alt="Background play">
</p>

## Install

**Android:** download the APK on your phone, open it and allow *Install unknown apps* for your browser or file manager when asked.

**iPhone:** download the IPA, then install it with [Sideloadly](https://sideloadly.io) or [AltStore](https://altstore.io) using your own Apple ID.
After installing, trust your Apple ID in *Settings → General → VPN & Device Management* and turn on *Developer Mode* in *Settings → Privacy & Security*.
New to sideloading? Follow the [step-by-step iPhone guide with video](https://reachsaichandan-wq.github.io/KokilaMusic/install-iphone.html).
With a free Apple ID the app has to be refreshed every 7 days.

## Data

- Music, videos, comments and your library come from YouTube Music, through [YouTube.js](https://github.com/LuanRT/YouTube.js).
- Synced lyrics from [LRCLIB](https://lrclib.net) and YouTube.
- [SponsorBlock](https://sponsor.ajay.app) to skip non-music segments.
- [Return YouTube Dislike](https://returnyoutubedislike.com) for dislike counts.
- [Last.fm](https://www.last.fm) for scrobbling, when you connect it.

## Privacy

KokilaMusic has no server of its own. It talks to YouTube Music and the services above directly from your phone.
Your sign-in session is kept in the phone's secure storage and never leaves it.
Optional usage analytics (Microsoft Clarity) help find crashes and confusing screens; account screens are never recorded, and you can turn it off in *Settings → About → Share usage data*.

## Build it yourself

Built with [Expo](https://expo.dev) SDK 58 and React Native. It needs a development build (Expo Go doesn't include the app's native modules).

```bash
npm install
npx eas-cli build --profile development --platform android
npx expo start --dev-client
```

Release builds:

```bash
npx eas-cli build -p android --profile production   # APK
npx eas-cli build -p ios --profile sideload         # unsigned IPA
```

Checks: `npx tsc --noEmit` and `npx expo lint`.

## Author

Made by **[Sai](https://github.com/reachsaichandan-wq)**.

## License

[GPL-3.0](LICENSE). KokilaMusic is not affiliated with Google or YouTube.
