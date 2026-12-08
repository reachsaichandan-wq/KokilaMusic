import * as WebBrowser from 'expo-web-browser';

import { Cap, Note, SettingsPage } from '@/components/settings-page';
import { Group, Row } from '@/components/ui';

import { tr } from '@/lib/i18n';
const LIBS: [string, string, string][] = [
  ['Expo & React Native', tr('App framework'), 'MIT'],
  ['Expo Router', tr('Navigation'), 'MIT'],
  ['expo-audio', tr('Playback engine'), 'MIT'],
  ['expo-sqlite', tr('Local database'), 'MIT'],
  ['expo-blur & expo-glass-effect', tr('Glass effects'), 'MIT'],
  ['youtubei.js', tr('YouTube Music client'), 'MIT'],
  ['React Native Reanimated', tr('Animation'), 'MIT'],
  ['react-native-webview', tr('Sign-in page'), 'MIT'],
  ['Zustand', tr('State'), 'MIT'],
  ['fflate', tr('Compression'), 'MIT'],
  ['Inter', tr('Typeface'), 'OFL-1.1'],
];

/** Credits.dc.html */
export default function Credits() {
  return (
    <SettingsPage title={tr('Credits')}>
      <Cap>{tr('AUTHOR')}</Cap>
      <Group>
        <Row first title={tr('Sai')} sub={tr('Creator of KokilaMusic')} onPress={() => WebBrowser.openBrowserAsync('https://github.com/reachsaichandan-wq')} />
        <Row title={tr('Source code')} value="GitHub" onPress={() => WebBrowser.openBrowserAsync('https://github.com/reachsaichandan-wq/KokilaMusic')} />
      </Group>
      <Cap>{tr('THIRD-PARTY LIBRARIES')}</Cap>
      <Group>
        {LIBS.map(([t, sub, l], i) => <Row key={t} first={i === 0} title={t} sub={sub} value={l} />)}
      </Group>
      <Note>{tr('Lyrics from LRCLIB and YouTube Music, segments from SponsorBlock, ratings from Return YouTube Dislike.')}</Note>
    </SettingsPage>
  );
}
