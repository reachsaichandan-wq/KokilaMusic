/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
// Apple Watch app: a remote for the iPhone app (now playing, play/pause, skip, like).
// It plays nothing itself; the iPhone streams and the watch talks to it over WatchConnectivity.
module.exports = () => ({
  type: 'watch',
  name: 'KokilaWatch',
  displayName: 'Kokila',
  bundleIdentifier: '.watchkitapp',
  deploymentTarget: '10.0',
  icon: '../../assets/images/icon.png',
  colors: { $accent: '#FF3B6B' },
  frameworks: ['SwiftUI', 'WatchConnectivity'],
});
