import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { DetailScreen } from '@/components/detail';
import { openActions } from '@/components/media';
import { confirmDelete } from '@/components/settings-page';
import { Text } from '@/components/text';
import { ChipRow, Empty, Group, Icon, IconButton, SongRow, SwitchRow } from '@/components/ui';
import { C } from '@/constants/theme';
import { clearHistory, clearSearchHistory, historyByDay, removeSearch, searchHistory } from '@/lib/db';
import { playQueue } from '@/lib/player';
import { useSettings } from '@/lib/settings';

import { tr } from '@/lib/i18n';
const dayLabel = (ms: number) => {
  const d = new Date(ms);
  const today = new Date();
  const y = new Date(today.getTime() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return 'TODAY';
  if (d.toDateString() === y.toDateString()) return 'YESTERDAY';
  return d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }).toUpperCase();
};
const clock = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** History.dc.html: plays grouped by day, search history, pause switch. */
export default function History() {
  const [tab, setTab] = useState('Played');
  const [, bump] = useState(0);
  const tracking = useSettings((s) => s.localTracking);
  const saveSearch = useSettings((s) => s.saveSearchHistory);
  const set = useSettings((s) => s.set);
  const plays = historyByDay(300);
  const searches = searchHistory();

  const groups: { day: string; items: typeof plays }[] = [];
  for (const p of plays) {
    const day = dayLabel(p.playedAt);
    const g = groups[groups.length - 1];
    if (g?.day === day) g.items.push(p);
    else groups.push({ day, items: [p] });
  }

  return (
    <DetailScreen
      right={
        <IconButton
          name="trash"
          label={tr('Clear history')}
          onPress={() =>
            tab === 'Played'
              ? confirmDelete(tr('Clear listening history?'), tr('Stats, Replay Mix and recently played are reset. This cannot be undone.'), () => { clearHistory(); bump((x) => x + 1); })
              : confirmDelete(tr('Clear search history?'), tr('This cannot be undone.'), () => { clearSearchHistory(); bump((x) => x + 1); })
          }
        />
      }>
      <Text accessibilityRole="header" style={{ color: C.text, fontSize: 32, fontWeight: '800', paddingHorizontal: 16 }}>{tr('History')}</Text>
      <View style={{ marginTop: 12 }}>
        <ChipRow items={['Played', 'Searches']} active={tab} onSelect={setTab} />
      </View>
      <View style={{ paddingHorizontal: 16 }}>
        <Group>
          {tab === 'Played' ? (
            <SwitchRow first title={tr('Pause history')} sub={tr('Stops saving plays and recommendations from new plays')} value={!tracking} onChange={(v) => set('localTracking', !v)} />
          ) : (
            <SwitchRow first title={tr('Pause search history')} sub={tr('New searches are not saved')} value={!saveSearch} onChange={(v) => set('saveSearchHistory', !v)} />
          )}
        </Group>
      </View>

      {tab === 'Played' ? (
        groups.length ? (
          groups.map((g) => (
            <View key={g.day}>
              <Text style={{ color: C.text2, fontSize: 12, fontWeight: '700', letterSpacing: 0.8, marginTop: 24, marginBottom: 4, paddingHorizontal: 20 }}>{g.day}</Text>
              {g.items.map((t, i) => (
                <SongRow key={`${t.id}${t.playedAt}`} track={t} onPress={() => playQueue(g.items, i, 'History')} onMore={() => openActions(t)} right={<Text style={{ color: C.text3, fontSize: 12 }}>{clock(t.playedAt)}</Text>} />
              ))}
            </View>
          ))
        ) : (
          <Empty icon="clock" title={tr('Nothing played yet')} body={tracking ? tr('Songs you play show up here, grouped by day.') : tr('History is paused.')} />
        )
      ) : searches.length ? (
        <View style={{ paddingHorizontal: 16, marginTop: 10 }}>
          {searches.map((q) => (
            <Pressable key={q} onPress={() => router.push({ pathname: '/search', params: { q } })} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, height: 52, borderBottomWidth: 1, borderBottomColor: C.hairline }} accessibilityRole="button">
              <Icon name="clock" size={18} color={C.text2} />
              <Text style={{ color: C.text, fontSize: 16, flex: 1 }} numberOfLines={1}>{q}</Text>
              <IconButton glass={false} name="xmark" size={14} color={C.text2} label={tr('Remove {q}', { q: q })} onPress={() => { removeSearch(q); bump((x) => x + 1); }} />
            </Pressable>
          ))}
        </View>
      ) : (
        <Empty icon="magnifyingglass" title={tr('No searches')} />
      )}
    </DetailScreen>
  );
}
