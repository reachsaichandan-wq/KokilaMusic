import * as WebBrowser from 'expo-web-browser';

import { Cap, Note, SettingsPage } from '@/components/settings-page';
import { Group, Row } from '@/components/ui';

const LIBS: [string, string, string][] = [
  ['Expo & React Native', 'App framework', 'MIT'],
  ['Expo Router', 'Navigation', 'MIT'],
  ['expo-audio', 'Playback engine', 'MIT'],
  ['expo-sqlite', 'Local database', 'MIT'],
  ['expo-blur & expo-glass-effect', 'Glass effects', 'MIT'],
  ['youtubei.js', 'YouTube Music client', 'MIT'],
  ['React Native Reanimated', 'Animation', 'MIT'],
  ['react-native-webview', 'Sign-in page', 'MIT'],
  ['Zustand', 'State', 'MIT'],
  ['fflate', 'Compression', 'MIT'],
  ['Inter', 'Typeface', 'OFL-1.1'],
];

/** Credits.dc.html */
export default function Credits() {
  return (
    <SettingsPage title="Credits">
      <Cap>AUTHOR</Cap>
      <Group>
        <Row first title="Sai" sub="Creator of KokilaMusic" onPress={() => WebBrowser.openBrowserAsync('https://github.com/reachsaichandan-wq')} />
        <Row title="Source code" value="GitHub" onPress={() => WebBrowser.openBrowserAsync('https://github.com/reachsaichandan-wq/KokilaMusic')} />
      </Group>
      <Cap>THIRD-PARTY LIBRARIES</Cap>
      <Group>
        {LIBS.map(([t, sub, l], i) => <Row key={t} first={i === 0} title={t} sub={sub} value={l} />)}
      </Group>
      <Note>Lyrics from LRCLIB and YouTube Music, segments from SponsorBlock, ratings from Return YouTube Dislike.</Note>
    </SettingsPage>
  );
}
