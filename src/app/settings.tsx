import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { router, type Href } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { choose, confirmDelete, LANGS, SettingsPage, STYLE_NAMES } from '@/components/settings-page';
import { Text } from '@/components/text';
import { Button, Group, Row, SwitchRow } from '@/components/ui';
import { C } from '@/constants/theme';
import { exportBackup, importBackup } from '@/lib/db';
import { cacheSize, clearCache, downloadsSize, fmtBytes } from '@/lib/downloads';
import { useSettings, type Settings } from '@/lib/settings';
import { configureClient } from '@/lib/yt/client';

const REGIONS: [string, string][] = [['US', 'United States'], ['IN', 'India'], ['GB', 'United Kingdom'], ['CA', 'Canada'], ['AU', 'Australia'], ['DE', 'Germany'], ['FR', 'France'], ['JP', 'Japan'], ['KR', 'South Korea'], ['BR', 'Brazil'], ['MX', 'Mexico'], ['ID', 'Indonesia'], ['VN', 'Vietnam']];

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
      Alert.alert('Restored', 'Your library, playlists and history were imported.');
      refresh();
    } catch (e) {
      Alert.alert('Import failed', e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <SettingsPage title="Settings">
      <Group title="User interface">
        <Row first title="Theme" sub="App appearance" value={s.theme === 'amoled' ? 'AMOLED' : 'Dark'} onPress={go('/settings/appearance')} />
        <Row title="Now playing style" sub="Layout of the full player" value={STYLE_NAMES[s.playerStyle]} onPress={go('/settings/appearance')} />
        <Row title="Lyrics" sub="Sources, timing and translation" onPress={go('/settings/lyrics')} />
        <SwitchRow title="Liquid Glass effect" sub="Blurred artwork behind the player and pages" value={s.blurBackground} onChange={(v) => set('blurBackground', v)} />
      </Group>

      <Group title="Content">
        <Row first title="YouTube account" sub={s.signedInName ? `Signed in as ${s.signedInName}` : 'Not signed in'} onPress={go('/settings/accounts')} />
        <Row title="Language" sub="App and content language" value={LANGS.find((l) => l[0] === s.language)?.[1] ?? s.language} onPress={() => choose('Language', LANGS, (v) => setContent('language', v))} />
        <Row title="Content country" sub="Charts and recommendations" value={REGIONS.find((r) => r[0] === s.location)?.[1] ?? s.location} onPress={() => choose('Content country', REGIONS, (v) => setContent('location', v))} />
        <Row title="Playback & quality" sub="Streaming quality, speed, SponsorBlock" value={s.quality === 'high' ? 'High' : 'Data saver'} onPress={go('/settings/playback')} />
        <Row title="Downloads" sub="Songs saved for offline" value={fmtBytes(downloadsSize())} onPress={go('/downloads')} />
      </Group>

      <Group title="Listening history">
        <SwitchRow first title="Local listening tracking" sub="Powers Replay Mix, Wrapped and stats. Stays on this device" value={s.localTracking} onChange={(v) => set('localTracking', v)} />
        <Row title="History" sub="Everything you have played and searched" onPress={go('/history')} />
        <Row title="Insights" sub="Minutes, top artists, listening clock" onPress={go('/wrapped')} />
      </Group>

      <Group title="Services">
        <Row first title="Accounts & services" sub="YouTube Music, Last.fm" onPress={go('/settings/accounts')} />
        <Row title="Listen Together" sub={s.togetherEnabled ? 'Enabled' : 'Off'} onPress={go('/settings/together')} />
      </Group>

      <Group title="Storage">
        <Row first title="Downloaded" sub="Songs saved for offline" value={fmtBytes(downloadsSize())} onPress={go('/downloads')} />
        <Row danger title="Clear cache" sub="Artwork and temporary files" value={fmtBytes(cacheSize())} onPress={() => confirmDelete('Clear cache?', 'Cached images and temporary files are removed. Downloads are kept.', () => { clearCache(); refresh(); })} />
      </Group>

      <Group title="Backup">
        <Row first icon="square.and.arrow.up" title="Backup now" sub="Library, playlists, history and settings as one JSON file" onPress={doExport} />
        <Row icon="square.and.arrow.down" title="Restore your data" sub="From a backup file" onPress={doImport} />
      </Group>

      <Group title="About us">
        <Row first title="Version" sub="KokilaMusic for iOS & Android 1.0" onPress={go('/settings/about')} />
        <Row title="Author" sub="Sai" onPress={go('/settings/credits')} />
        <Row title="Privacy" sub="What this app connects to" onPress={go('/settings/about')} />
      </Group>

      <Group title="Developer options">
        <Row first title="App log" sub="Warnings and errors from this session" onPress={go('/settings/app-log')} />
      </Group>

      <View style={{ marginTop: 24 }}>
        <Button kind="danger" label="Reset settings" onPress={() => confirmDelete('Reset all settings?', 'Your library and history are kept.', () => s.reset(), 'Reset')} />
      </View>
      <Text style={{ color: C.text3, fontSize: 12, textAlign: 'center', marginTop: 16 }}>KokilaMusic 1.0</Text>
      <Text style={{ color: C.text2, fontSize: 13, fontWeight: '600', textAlign: 'center', marginTop: 6 }} accessibilityLabel="Made in India">Made in India 🇮🇳</Text>
    </SettingsPage>
  );
}
