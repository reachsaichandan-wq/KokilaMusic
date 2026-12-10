import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { router, type Href } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { choose, confirmDelete, SettingsPage, STYLE_NAMES } from '@/components/settings-page';
import { Text } from '@/components/text';
import { Button, Group, Row, SwitchRow } from '@/components/ui';
import { C } from '@/constants/theme';
import { exportBackup, importBackup } from '@/lib/db';
import { currentLanguage, LANGUAGES, tr } from '@/lib/i18n';
import { cacheSize, clearCache, downloadsSize, fmtBytes } from '@/lib/downloads';
import { useSettings, type Settings } from '@/lib/settings';
import { configureClient } from '@/lib/yt/client';
import { openPage } from '@/lib/tab-chrome';

const REGIONS: [string, string][] = [['US', tr('United States')], ['IN', tr('India')], ['GB', tr('United Kingdom')], ['CA', tr('Canada')], ['AU', tr('Australia')], ['DE', tr('Germany')], ['FR', tr('France')], ['JP', tr('Japan')], ['KR', tr('South Korea')], ['BR', tr('Brazil')], ['MX', tr('Mexico')], ['ID', tr('Indonesia')], ['VN', tr('Vietnam')]];

const go = (href: Href) => () => router.push(href);

/** Settings.dc.html: grouped hub; detailed options live on their own pages. */
export default function SettingsScreen() {
  const s = useSettings();
  const set = s.set;
  const [, bump] = useState(0);
  const refresh = () => bump((x) => x + 1);

  const setContent = <K extends 'language' | 'location'>(k: K, v: Settings[K]) => {
    set(k, v);
    const n = useSettings.getState();
    configureClient({ lang: n.language, location: n.location });
  };

  const doExport = async () => {
    const f = new File(Paths.cache, `kokilamusic-backup-${new Date().toISOString().slice(0, 10)}.json`);
    f.write(exportBackup());
    if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(f.uri, { mimeType: 'application/json', UTI: 'public.json' });
  };
  const doImport = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: 'application/json', copyToCacheDirectory: true });
    if (r.canceled || !r.assets?.[0]) return;
    try {
      importBackup(await new File(r.assets[0].uri).text());
      useSettings.getState().hydrate();
      Alert.alert(tr('Restored'), tr('Your library, playlists and history were imported.'));
      refresh();
    } catch (e) {
      Alert.alert(tr('Import failed'), e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <SettingsPage title={tr('Settings')}>
      <Group title={tr('User interface')}>
        <Row first title={tr('Theme')} sub={tr('App appearance')} value={s.theme === 'amoled' ? 'AMOLED' : tr('Dark')} onPress={go('/settings/appearance')} />
        <Row title={tr('Now playing style')} sub={tr('Layout of the full player')} value={STYLE_NAMES[s.playerStyle]} onPress={go('/settings/appearance')} />
        <Row title={tr('Lyrics')} sub={tr('Sources, timing and translation')} onPress={go('/settings/lyrics')} />
        <SwitchRow title={tr('Liquid Glass effect')} sub={tr('Blurred artwork behind the player and pages')} value={s.blurBackground} onChange={(v) => set('blurBackground', v)} />
      </Group>

      <Group title={tr('Content')}>
        <Row first title={tr('YouTube account')} sub={s.signedInName ? tr('Signed in as {signedInName}', { signedInName: s.signedInName }) : tr('Not signed in')} onPress={go('/settings/accounts')} />
        <Row title={tr('Language')} sub={tr('App and content language')} value={LANGUAGES.find((l) => l.code === currentLanguage())?.name} onPress={go('/settings/language' as Href)} />
        <Row title={tr('Content country')} sub={tr('Charts and recommendations')} value={REGIONS.find((r) => r[0] === s.location)?.[1] ?? s.location} onPress={() => choose(tr('Content country'), REGIONS, (v) => setContent('location', v))} />
        <Row title={tr('Playback & quality')} sub={tr('Streaming quality, speed, SponsorBlock')} value={s.quality === 'high' ? tr('High') : tr('Data saver')} onPress={go('/settings/playback')} />
        <Row title={tr('Downloads')} sub={tr('Songs saved for offline')} value={fmtBytes(downloadsSize())} onPress={() => openPage('/downloads', 'library')} />
      </Group>

      <Group title={tr('Listening history')}>
        <SwitchRow first title={tr('Local listening tracking')} sub={tr('Powers Replay Mix, Wrapped and stats. Stays on this device')} value={s.localTracking} onChange={(v) => set('localTracking', v)} />
        <Row title={tr('History')} sub={tr('Everything you have played and searched')} onPress={() => openPage('/history', 'library')} />
        <Row title={tr('Insights')} sub={tr('Minutes, top artists, listening clock')} onPress={go('/wrapped')} />
      </Group>

      <Group title={tr('Services')}>
        <Row first title={tr('Accounts & services')} sub={tr('YouTube Music, Last.fm')} onPress={go('/settings/accounts')} />
        <Row title={tr('Listen Together')} sub={s.togetherEnabled ? tr('Enabled') : tr('Off')} onPress={go('/settings/together')} />
      </Group>

      <Group title={tr('Storage')}>
        <Row first title={tr('Downloaded')} sub={tr('Songs saved for offline')} value={fmtBytes(downloadsSize())} onPress={go('/downloads')} />
        <Row danger title={tr('Clear cache')} sub={tr('Artwork and temporary files')} value={fmtBytes(cacheSize())} onPress={() => confirmDelete(tr('Clear cache?'), tr('Cached images and temporary files are removed. Downloads are kept.'), () => { clearCache(); refresh(); })} />
      </Group>

      <Group title={tr('Backup')}>
        <Row first icon="square.and.arrow.up" title={tr('Backup now')} sub={tr('Library, playlists, history and settings as one JSON file')} onPress={doExport} />
        <Row icon="square.and.arrow.down" title={tr('Restore your data')} sub={tr('From a backup file')} onPress={doImport} />
      </Group>

      <Group title={tr('About us')}>
        <Row first title={tr('Version')} sub={tr('KokilaMusic for iOS & Android 1.0')} onPress={go('/settings/about')} />
        <Row title={tr('Author')} sub={tr('Sai')} onPress={go('/settings/credits')} />
        <Row title={tr('Privacy')} sub={tr('What this app connects to')} onPress={go('/settings/about')} />
      </Group>

      <Group title={tr('Developer options')}>
        <Row first title={tr('App log')} sub={tr('Warnings and errors from this session')} onPress={go('/settings/app-log')} />
      </Group>

      <View style={{ marginTop: 24 }}>
        <Button kind="danger" label={tr('Reset settings')} onPress={() => confirmDelete(tr('Reset all settings?'), tr('Your library and history are kept.'), () => s.reset(), tr('Reset'))} />
      </View>
      <Text style={{ color: C.text3, fontSize: 12, textAlign: 'center', marginTop: 16 }}>{tr('KokilaMusic 1.0')}</Text>
      <Text style={{ color: C.text2, fontSize: 13, fontWeight: '600', textAlign: 'center', marginTop: 6 }} accessibilityLabel={tr('Made in India')}>{tr('Made in India 🇮🇳')}</Text>
    </SettingsPage>
  );
}
