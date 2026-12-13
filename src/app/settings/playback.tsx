import { Pressable, View } from 'react-native';

import { Cap, choose, Note, SettingsPage } from '@/components/settings-page';
import { Text } from '@/components/text';
import { Glass, Group, Row, SwitchRow } from '@/components/ui';
import { C } from '@/constants/theme';
import { preloadSettingsChanged } from '@/lib/preload';
import { useSettings } from '@/lib/settings';

import { tr } from '@/lib/i18n';
const SB_CATS: [string, string][] = [['sponsor', 'Sponsor'], ['selfpromo', 'Self-promotion'], ['interaction', 'Like/subscribe reminder'], ['intro', 'Intro'], ['outro', 'Outro / end cards'], ['preview', 'Preview / recap'], ['music_offtopic', 'Non-music section'], ['filler', 'Filler']];

/** PlaybackSettings.dc.html */
export default function Playback() {
  const s = useSettings();
  const set = s.set;
  const toggleCat = (c: string, on: boolean) => set('sponsorCategories', on ? [...s.sponsorCategories, c] : s.sponsorCategories.filter((x) => x !== c));

  return (
    <SettingsPage title={tr('Playback & quality')}>
      <Cap>{tr('AUDIO')}</Cap>
      <Glass style={{ borderRadius: 22, padding: 4, flexDirection: 'row' }}>
        {([['low', tr('Data saver')], ['high', tr('High')]] as const).map(([k, n]) => {
          const on = s.quality === k;
          return (
            <Pressable key={k} onPress={() => set('quality', k)} accessibilityRole="radio" accessibilityState={{ checked: on }} style={{ flex: 1, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? '#fff' : 'transparent' }}>
              <Text style={{ color: on ? '#0b0b0f' : C.text, fontSize: 13, fontWeight: '700' }}>{n}</Text>
            </Pressable>
          );
        })}
      </Glass>

      <Group>
        <Row first title={tr('Download quality')} value={s.downloadQuality === 'high' ? tr('High') : tr('Data saver')} onPress={() => choose(tr('Download quality'), [['high', tr('High')], ['low', tr('Data saver')]], (v) => set('downloadQuality', v as 'high' | 'low'))} />
        <SwitchRow title={tr('Download on Wi-Fi only')} value={s.wifiOnlyDownloads} onChange={(v) => set('wifiOnlyDownloads', v)} />
        <Row title={tr('Playback speed')} value={`${s.playbackSpeed}×`} onPress={() => choose(tr('Playback speed'), [0.5, 0.75, 1, 1.25, 1.5, 2].map((x) => [x, `${x}×`] as [number, string]), (v) => set('playbackSpeed', v))} />
      </Group>

      <Group>
        <SwitchRow first title={tr('Normalize volume')} sub={tr('Keep loudness even between songs')} value={s.normalizeVolume} onChange={(v) => set('normalizeVolume', v)} />
        <SwitchRow title={tr('Save playback state')} sub={tr('Resume the queue where you left off')} value={s.resumeOnStart} onChange={(v) => set('resumeOnStart', v)} />
        <SwitchRow
          title={tr('Preload upcoming songs')}
          sub={tr('Saves the next 10 songs while one plays, so they keep playing on a weak network')}
          value={s.preloadSongs}
          onChange={(v) => {
            set('preloadSongs', v);
            preloadSettingsChanged();
          }}
        />
        {s.preloadSongs ? (
          <SwitchRow
            title={tr('Also on mobile data')}
            sub={tr('About 40 MB per 10 songs at High quality; less with Data saver')}
            value={s.preloadOnCellular}
            onChange={(v) => {
              set('preloadOnCellular', v);
              preloadSettingsChanged();
            }}
          />
        ) : null}
        <SwitchRow title={tr('Autoplay similar songs')} sub={tr('Keeps a radio going when the queue ends')} value={s.autoplayRadio} onChange={(v) => set('autoplayRadio', v)} />
        <SwitchRow title={tr('Show dislikes')} sub={tr('From Return YouTube Dislike')} value={s.dislikes} onChange={(v) => set('dislikes', v)} />
      </Group>

      <Group title="SponsorBlock">
        <SwitchRow first title={tr('Enable SponsorBlock')} sub={tr('Skip sponsor and intro segments · sponsor.ajay.app')} value={s.sponsorBlock} onChange={(v) => set('sponsorBlock', v)} />
        {s.sponsorBlock ? SB_CATS.map(([k, t]) => <SwitchRow key={k} title={t} value={s.sponsorCategories.includes(k)} onChange={(v) => toggleCat(k, v)} />) : null}
      </Group>
      <View>
        <Note>{tr('Equalizer, crossfade and audio effects are not supported by this player engine yet.')}</Note>
      </View>
    </SettingsPage>
  );
}
