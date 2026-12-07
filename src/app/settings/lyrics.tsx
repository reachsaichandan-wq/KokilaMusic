import { Cap, SettingsPage } from '@/components/settings-page';
import { Text } from '@/components/text';
import { Group, IconButton, Row } from '@/components/ui';
import { View } from 'react-native';
import { C } from '@/constants/theme';
import { clearLyricsCache } from '@/lib/db';
import { useSettings, type LyricsSource } from '@/lib/settings';

const NAMES: Record<LyricsSource, [string, string]> = {
  lrclib: ['LRCLIB', 'line-synced'],
  youtube: ['YouTube Music', 'plain fallback'],
};
const ALL: LyricsSource[] = ['lrclib', 'youtube'];

/** LyricsSettings.dc.html: source order and timing. */
export default function LyricsSettings() {
  const s = useSettings();
  const set = s.set;
  const order = [...s.lyricsSources, ...ALL.filter((x) => !s.lyricsSources.includes(x))];
  const move = (k: LyricsSource, d: -1 | 1) => {
    const on = s.lyricsSources.slice();
    const i = on.indexOf(k);
    const j = i + d;
    if (i < 0 || j < 0 || j >= on.length) return;
    [on[i], on[j]] = [on[j], on[i]];
    set('lyricsSources', on);
  };
  const toggle = (k: LyricsSource) => set('lyricsSources', s.lyricsSources.includes(k) ? s.lyricsSources.filter((x) => x !== k) : [...s.lyricsSources, k]);

  return (
    <SettingsPage title="Lyrics">
      <Cap>SOURCES · IN ORDER</Cap>
      <Group>
        {order.map((k, i) => {
          const on = s.lyricsSources.includes(k);
          const idx = s.lyricsSources.indexOf(k);
          return (
            <Row
              key={k}
              first={i === 0}
              title={`${on ? idx + 1 : '–'}  ${NAMES[k][0]}`}
              sub={on ? NAMES[k][1] : 'off · tap to enable'}
              onPress={() => toggle(k)}
              right={
                on ? (
                  <View style={{ flexDirection: 'row' }}>
                    <IconButton glass={false} name="chevron.up" size={14} label={`Move ${NAMES[k][0]} up`} onPress={() => move(k, -1)} />
                    <IconButton glass={false} name="chevron.down" size={14} label={`Move ${NAMES[k][0]} down`} onPress={() => move(k, 1)} />
                  </View>
                ) : <Text style={{ color: C.text3 }}>Off</Text>
              }
            />
          );
        })}
      </Group>

      <Group title="Timing">
        <Row first title="Lyrics offset" sub="Tap to reset" value={`${s.lyricsOffsetMs} ms`} onPress={() => set('lyricsOffsetMs', 0)} />
        <Row title="Earlier by 250 ms" onPress={() => set('lyricsOffsetMs', s.lyricsOffsetMs - 250)} />
        <Row title="Later by 250 ms" onPress={() => set('lyricsOffsetMs', s.lyricsOffsetMs + 250)} />
        <Row danger title="Clear lyrics cache" onPress={() => clearLyricsCache()} />
      </Group>
    </SettingsPage>
  );
}
