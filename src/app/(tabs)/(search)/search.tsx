import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text, TextInput } from '@/components/text';

import { ArtBackdrop } from '@/components/backdrop';
import { openActions, openVideo } from '@/components/media';
import { Art, ChipRow, Empty, ErrorView, Icon, Loading, MoodTile, SectionTitle, openItem, subtitleOf } from '@/components/ui';
import { C, MOOD_COLORS } from '@/constants/theme';
import { addSearch, clearSearchHistory, removeSearch, searchHistory } from '@/lib/db';
import { playRadio } from '@/lib/player';
import { useSettings } from '@/lib/settings';
import { itemToTrack, type Item, type Shelf } from '@/lib/types';
import { moodsAndGenres, search, suggestions, type SearchFilter } from '@/lib/yt/client';

import { tr } from '@/lib/i18n';
import { openPage } from '@/lib/tab-chrome';
const FILTERS: { label: string; f: SearchFilter }[] = [
  { label: tr('All'), f: 'all' },
  { label: tr('Songs'), f: 'song' },
  { label: tr('Videos'), f: 'video' },
  { label: tr('Albums'), f: 'album' },
  { label: tr('Artists'), f: 'artist' },
  { label: tr('Playlists'), f: 'playlist' },
  { label: tr('Featured playlists'), f: 'community_playlist' },
  { label: tr('Podcasts'), f: 'podcast' },
];

export default function SearchScreen() {
  const [q, setQ] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [filter, setFilter] = useState<SearchFilter>('all');
  const [sug, setSug] = useState<{ queries: string[]; items: Item[] }>({ queries: [], items: [] });
  const [res, setRes] = useState<{ top?: Item; items: Item[] } | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [moods, setMoods] = useState<Shelf[]>([]);
  const [history, setHistory] = useState(searchHistory());
  const saveHistory = useSettings((s) => s.saveSearchHistory);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { moodsAndGenres().then(setMoods).catch(() => {}); }, []);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (!q.trim() || q === submitted) return;
    timer.current = setTimeout(() => suggestions(q).then(setSug).catch(() => {}), 220);
  }, [q, submitted]);

  const run = async (query: string, f = filter) => {
    if (!query.trim()) return;
    setSubmitted(query);
    setQ(query);
    setRes(null);
    setErr(null);
    if (saveHistory) { addSearch(query); setHistory(searchHistory()); }
    try { setRes(await search(query, f)); } catch (e) { setErr(e); }
  };

  // Opened from History with ?q=: run that search once.
  const { q: qParam } = useLocalSearchParams<{ q?: string }>();
  const ran = useRef('');
  useEffect(() => {
    if (!qParam || ran.current === qParam) return;
    ran.current = qParam;
    Promise.resolve().then(() => run(qParam));
  });

  const tap = (i: Item) => (i.kind === 'video' ? openVideo(i) : i.kind === 'song' ? playRadio(itemToTrack(i)) : openItem(i));
  const typing = q.length > 0 && q !== submitted;

  const insets = useSafeAreaInsets();
  const android = Platform.OS === 'android';
  const clear = () => { setQ(''); setSubmitted(''); setRes(null); };

  return (
    <>
      {android ? <Stack.Screen options={{ headerShown: false }} /> : null}
      <Stack.Title>{tr('Search')}</Stack.Title>
      {android ? null : <Stack.SearchBar
        placement="automatic"
        placeholder={tr('Songs, albums, artists, podcasts')}
        onChangeText={(e: any) => setQ(e.nativeEvent?.text ?? e)}
        onSearchButtonPress={(e: any) => run(e.nativeEvent?.text ?? q)}
        onCancelButtonPress={clear}
      />}
      <ArtBackdrop />
      {/* Android: its toolbar search is a bare icon over a solid bar, so the page draws its own header with an always-visible field. */}
      {android ? (
        <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 10, gap: 12 }}>
          <Text accessibilityRole="header" style={{ color: C.text, fontSize: 30, fontWeight: '800', letterSpacing: -0.5 }}>{tr('Search')}</Text>
          <View style={{ height: 48, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 10 }}>
            <Icon name="magnifyingglass" size={18} color={C.text2} />
            <TextInput
              value={q}
              onChangeText={setQ}
              onSubmitEditing={() => run(q)}
              placeholder={tr('Songs, albums, artists, podcasts')}
              placeholderTextColor={C.text3}
              returnKeyType="search"
              autoCorrect={false}
              style={{ flex: 1, color: C.text, fontSize: 16, paddingVertical: 0 }}
              accessibilityLabel={tr('Search')}
            />
            {q ? (
              <Pressable onPress={clear} hitSlop={10} accessibilityRole="button" accessibilityLabel={tr('Clear search')}>
                <Icon name="xmark.circle.fill" size={18} color={C.text2} />
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}
      <ScrollView contentInsetAdjustmentBehavior="automatic" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingBottom: 160 }}>
        {typing ? (
          <View>
            {sug.queries.map((x) => (
              <Pressable key={x} onPress={() => run(x)} style={{ height: 48, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 }}>
                <Icon name="magnifyingglass" size={16} color={C.text2} />
                <Text style={{ color: C.text, fontSize: 16, flex: 1 }}>{x}</Text>
                <Pressable onPress={() => setQ(x + ' ')} hitSlop={8} accessibilityLabel={tr('Fill search')}><Icon name="arrow.up.left" size={14} color={C.text3} /></Pressable>
              </Pressable>
            ))}
            {sug.items.map((i) => <ResultRow key={i.id} item={i} onPress={() => tap(i)} />)}
          </View>
        ) : submitted ? (
          <View>
            <View style={{ marginVertical: 10 }}>
              <ChipRow items={FILTERS.map((x) => x.label)} active={FILTERS.find((x) => x.f === filter)?.label} onSelect={(l) => { const f = FILTERS.find((x) => x.label === l)!.f; setFilter(f); run(submitted, f); }} />
            </View>
            {err ? <ErrorView error={err} retry={() => run(submitted)} /> : !res ? <Loading /> : !res.items.length ? <Empty title={tr('No results')} body={tr('Nothing found for “{submitted}”.', { submitted: submitted })} /> : null}
            {res?.top ? (
              <Pressable onPress={() => tap(res.top!)} style={{ marginHorizontal: 16, padding: 14, borderRadius: 22, backgroundColor: C.card, flexDirection: 'row', gap: 14, alignItems: 'center' }}>
                <Art uri={res.top.thumb} size={84} round={res.top.kind === 'artist'} radius={12} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: C.roseSoft, fontSize: 12, fontWeight: '700' }}>{tr('TOP RESULT')}</Text>
                  <Text style={{ color: C.text, fontSize: 20, fontWeight: '800' }} numberOfLines={2}>{res.top.title}</Text>
                  <Text style={{ color: C.text2, fontSize: 13 }} numberOfLines={1}>{subtitleOf(res.top)}</Text>
                </View>
              </Pressable>
            ) : null}
            {res?.items.map((i, idx) => <ResultRow key={i.id + idx} item={i} onPress={() => tap(i)} />)}
          </View>
        ) : (
          <View>
            {history.length ? (
              <View>
                <SectionTitle title={tr('Recent searches')} action={tr('Clear')} onAction={() => { clearSearchHistory(); setHistory([]); }} />
                {history.slice(0, 8).map((h) => (
                  <Pressable key={h} onPress={() => run(h)} style={{ height: 46, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 }}>
                    <Icon name="clock.arrow.circlepath" size={16} color={C.text2} />
                    <Text style={{ color: C.text, fontSize: 16, flex: 1 }}>{h}</Text>
                    <Pressable onPress={() => { removeSearch(h); setHistory(searchHistory()); }} hitSlop={8} accessibilityLabel={tr('Remove {h}', { h: h })}><Icon name="xmark" size={13} color={C.text3} /></Pressable>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <Pressable onPress={() => openPage('/charts')} style={{ marginHorizontal: 16, marginTop: 14, height: 52, borderRadius: 26, backgroundColor: C.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              <Icon name="chart.bar.fill" size={18} color={C.roseSoft} />
              <Text style={{ color: C.text, fontWeight: '700', fontSize: 16 }}>{tr('Charts')}</Text>
            </Pressable>
            {moods.map((sh) => (
              <View key={sh.title}>
                <SectionTitle title={sh.title} />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: 16 }}>
                  {sh.items.map((m, i) => <View key={m.id + i} style={{ width: '48%' }}><MoodTile item={m} color={MOOD_COLORS[i % MOOD_COLORS.length]} /></View>)}
                </View>
              </View>
            ))}
            {!moods.length ? <Loading /> : null}
          </View>
        )}
      </ScrollView>
    </>
  );
}

function ResultRow({ item, onPress }: { item: Item; onPress: () => void }) {
  const song = item.kind === 'song' || item.kind === 'video';
  const label = { song: 'Song', video: 'Video', album: 'Album', artist: 'Artist', playlist: 'Playlist', podcast: 'Podcast', episode: 'Episode', mood: '', unknown: '' }[item.kind];
  return (
    <Pressable onPress={onPress} onLongPress={song ? () => openActions(itemToTrack(item)) : undefined} style={{ height: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 }}>
      <Art uri={item.thumb} size={50} round={item.kind === 'artist'} radius={8} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>{item.title}</Text>
        <Text numberOfLines={1} style={{ color: C.text2, fontSize: 13 }}>{[label, subtitleOf(item)].filter(Boolean).join(' · ')}</Text>
      </View>
      {song ? <Pressable onPress={() => openActions(itemToTrack(item))} hitSlop={8} accessibilityLabel={tr('More')}><Icon name="ellipsis" size={18} color={C.text2} /></Pressable> : <Icon name="chevron.right" size={13} color={C.text3} />}
    </Pressable>
  );
}
