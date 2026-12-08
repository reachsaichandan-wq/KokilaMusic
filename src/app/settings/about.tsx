import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Image } from 'expo-image';
import { View } from 'react-native';

import { Cap, Note, SettingsPage } from '@/components/settings-page';
import { Text } from '@/components/text';
import { Group, Row, SwitchRow } from '@/components/ui';
import { C } from '@/constants/theme';
import { checkForAppUpdate, currentBuildLabel, useAppUpdate } from '@/lib/app-updates';
import { useSettings } from '@/lib/settings';

import { tr } from '@/lib/i18n';
const SRC = 'https://github.com/reachsaichandan-wq/KokilaMusic';

/** About.dc.html, plus the privacy list of every host the app talks to. */
export default function About() {
  const s = useSettings();
  const up = useAppUpdate();
  const upValue = { idle: tr('Check'), checking: tr('Checking…'), downloading: tr('Downloading…'), ready: tr('Restart to update'), none: tr('Up to date'), error: tr('Try again'), unavailable: tr('Not in dev builds') }[up.phase];
  return (
    <SettingsPage title={tr('About')}>
      <View style={{ alignItems: 'center', marginTop: 18, gap: 6 }}>
        <Image source={require('@/assets/images/icon.png')} style={{ width: 88, height: 88, borderRadius: 20 }} />
        <Text style={{ color: C.text, fontSize: 24, fontWeight: '800', marginTop: 8 }}>KokilaMusic</Text>
        <Text style={{ color: C.text2, fontSize: 14 }}>{tr('Version 1.0 · Expo SDK 58')}</Text>
        <Text style={{ color: C.text3, fontSize: 12 }}>{tr('By Sai')}</Text>
        <Text style={{ color: C.text, fontSize: 14, fontWeight: '700', marginTop: 4 }} accessibilityLabel={tr('Made in India')}>{tr('Made with ❤️ in India 🇮🇳')}</Text>
      </View>

      <Group>
        <Row first icon="arrow.down.circle" title={tr('Check for updates')} sub={currentBuildLabel()} value={upValue} onPress={up.phase === 'unavailable' ? undefined : () => void checkForAppUpdate(true)} />
        <Row icon="chevron.left.forwardslash.chevron.right" title={tr('Source code')} value="GitHub" onPress={() => WebBrowser.openBrowserAsync(SRC)} />
        <Row icon="exclamationmark.triangle" title={tr('Report a bug')} onPress={() => WebBrowser.openBrowserAsync(`${SRC}/issues`)} />
        <Row icon="doc.text" title={tr('Open-source licenses')} onPress={() => router.push('/settings/credits')} />
        <Row icon="list.bullet" title={tr('App log')} onPress={() => router.push('/settings/app-log')} />
      </Group>

      <Cap>{tr('WHAT THIS APP CONNECTS TO')}</Cap>
      <Group>
        <Row first title="music.youtube.com, *.googlevideo.com" sub={tr('Search, browse, streams')} />
        <Row title="lrclib.net" sub={s.lyricsSources.includes('lrclib') ? tr('Lyrics · on') : tr('Lyrics · off')} />
        <Row title="sponsor.ajay.app" sub={s.sponsorBlock ? tr('SponsorBlock · on') : tr('off')} />
        <Row title="returnyoutubedislikeapi.com" sub={s.dislikes ? tr('Dislike counts · on') : tr('off')} />
        <Row title="ws.audioscrobbler.com" sub={s.lastfmSession ? tr('Last.fm · connected') : tr('only after you connect')} />
        <Row title={s.togetherServer} sub={s.togetherEnabled ? tr('Listen Together · enabled') : 'off'} />
        <Row title={tr('clarity.ms (Microsoft Clarity)')} sub={s.analytics ? tr('Usage analytics · on') : tr('Usage analytics · off')} />
      </Group>

      <Cap>{tr('USAGE DATA')}</Cap>
      <Group>
        <SwitchRow first title={tr('Share usage data')} sub={tr('Anonymous screen recordings and taps via Microsoft Clarity, to find bugs and improve the app. Paused while you sign in.')} value={s.analytics} onChange={(v) => s.set('analytics', v)} />
      </Group>

      <Note>{tr('Free and open source under GPL-3.0. No ads, no own server. Usage analytics (Microsoft Clarity) is optional: turn it off above. Not affiliated with YouTube or Google.')}</Note>
    </SettingsPage>
  );
}
