import { Pressable, View } from 'react-native';

import { Cap, choose, Note, SettingsPage } from '@/components/settings-page';
import { Text } from '@/components/text';
import { Glass, Group, Row, SwitchRow } from '@/components/ui';
import { C } from '@/constants/theme';
import { useSettings } from '@/lib/settings';

const SB_CATS: [string, string][] = [['sponsor', 'Sponsor'], ['selfpromo', 'Self-promotion'], ['interaction', 'Like/subscribe reminder'], ['intro', 'Intro'], ['outro', 'Outro / end cards'], ['preview', 'Preview / recap'], ['music_offtopic', 'Non-music section'], ['filler', 'Filler']];

/** PlaybackSettings.dc.html */
export default function Playback() {
  const s = useSettings();
  const set = s.set;
  const toggleCat = (c: string, on: boolean) => set('sponsorCategories', on ? [...s.sponsorCategories, c] : s.sponsorCategories.filter((x) => x !== c));

  return (
    <SettingsPage title="Playback & quality">
      <Cap>AUDIO</Cap>
      <Glass style={{ borderRadius: 22, padding: 4, flexDirection: 'row' }}>
        {([['low', 'Data saver'], ['high', 'High']] as const).map(([k, n]) => {
          const on = s.quality === k;
          return (
            <Pressable key={k} onPress={() => set('quality', k)} accessibilityRole="radio" accessibilityState={{ checked: on }} style={{ flex: 1, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? '#fff' : 'transparent' }}>
              <Text style={{ color: on ? '#0b0b0f' : C.text, fontSize: 13, fontWeight: '700' }}>{n}</Text>
            </Pressable>
          );
        })}
      </Glass>

      <Group>
        <Row first title="Download quality" value={s.downloadQuality === 'high' ? 'High' : 'Data saver'} onPress={() => choose('Download quality', [['high', 'High'], ['low', 'Data saver']], (v) => set('downloadQuality', v as 'high' | 'low'))} />
        <SwitchRow title="Download on Wi-Fi only" value={s.wifiOnlyDownloads} onChange={(v) => set('wifiOnlyDownloads', v)} />
        <Row title="Playback speed" value={`${s.playbackSpeed}×`} onPress={() => choose('Playback speed', [0.5, 0.75, 1, 1.25, 1.5, 2].map((x) => [x, `${x}×`] as [number, string]), (v) => set('playbackSpeed', v))} />
      </Group>

      <Group>
        <SwitchRow first title="Normalize volume" sub="Keep loudness even between songs" value={s.normalizeVolume} onChange={(v) => set('normalizeVolume', v)} />
        <SwitchRow title="Save playback state" sub="Resume the queue where you left off" value={s.resumeOnStart} onChange={(v) => set('resumeOnStart', v)} />
        <SwitchRow title="Autoplay similar songs" sub="Keeps a radio going when the queue ends" value={s.autoplayRadio} onChange={(v) => set('autoplayRadio', v)} />
        <SwitchRow title="Show dislikes" sub="From Return YouTube Dislike" value={s.dislikes} onChange={(v) => set('dislikes', v)} />
      </Group>

      <Group title="SponsorBlock">
        <SwitchRow first title="Enable SponsorBlock" sub="Skip sponsor and intro segments · sponsor.ajay.app" value={s.sponsorBlock} onChange={(v) => set('sponsorBlock', v)} />
        {s.sponsorBlock ? SB_CATS.map(([k, t]) => <SwitchRow key={k} title={t} value={s.sponsorCategories.includes(k)} onChange={(v) => toggleCat(k, v)} />) : null}
      </Group>
      <View>
        <Note>Equalizer, crossfade and audio effects are not supported by this player engine yet.</Note>
      </View>
    </SettingsPage>
  );
}
