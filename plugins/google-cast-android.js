// Chromecast on Android only. react-native-google-cast's own plugin also rewrites the iOS app
// (Cast SDK pod, AppDelegate setup); iOS keeps AirPlay instead, and package.json excludes the
// library from iOS autolinking, so only the Android half of the plugin is applied here.
const { createRunOncePlugin, withAndroidManifest } = require('@expo/config-plugins');
const { withAndroidGoogleCast } = require('react-native-google-cast/lib/commonjs/plugin/withAndroidGoogleCast');

// The cast button falls back to Android's own Cast / volume / Bluetooth screens. Since Android 11 an
// app only sees other apps' screens it declares here, or Linking.sendIntent can't find them.
const OUTPUT_SCREENS = ['android.settings.CAST_SETTINGS', 'android.settings.panel.action.VOLUME', 'android.settings.BLUETOOTH_SETTINGS'];

const withOutputScreenQueries = (config) =>
  withAndroidManifest(config, (c) => {
    const manifest = c.modResults.manifest;
    const queries = (manifest.queries ??= [{}]);
    const q = queries[0];
    q.intent ??= [];
    for (const action of OUTPUT_SCREENS) {
      if (!q.intent.some((i) => i.action?.[0]?.$?.['android:name'] === action)) q.intent.push({ action: [{ $: { 'android:name': action } }] });
    }
    return c;
  });

const withGoogleCastAndroid = (config) =>
  withAndroidGoogleCast(withOutputScreenQueries(config), {
    receiverAppId: 'CC1AD845', // Google's Default Media Receiver
    expandedController: true,
    // Pinned so a new Cast SDK release can't change a build without us noticing.
    androidPlayServicesCastFrameworkVersion: '22.3.1',
  });

module.exports = createRunOncePlugin(withGoogleCastAndroid, 'google-cast-android');
