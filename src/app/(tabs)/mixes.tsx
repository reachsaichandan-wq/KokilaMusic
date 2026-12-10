import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, View, type ScrollViewInstance } from 'react-native';
import { Text } from '@/components/text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CollapsingTitle } from '@/components/collapsing-title';
import { ShelfView } from '@/components/media';
import { Art, ErrorView, Icon, IconButton, Loading, SectionTitle } from '@/components/ui';
import { C } from '@/constants/theme';
import { mostPlayed } from '@/lib/db';
import { useLoad, useNow } from '@/lib/hooks';
import { playRadio } from '@/lib/player';
import { artistNames, type Shelf } from '@/lib/types';
import { explore, home } from '@/lib/yt/client';
import { onTabScroll, useScrollToTopOnRetap } from '@/lib/tab-chrome';

import { tr } from '@/lib/i18n';
const DAY = 86_400_000;

// YouTube's auto-generated mixes (Supermix, My Mix, Discover, artist and mood mixes) are RD… playlists.
const MIX_ID = /^(VL)?RD(TMAK|AMPL|CLAK|EM|AT|AO|MM|Q)/;
const isMixShelf = (sh: Shelf) =>
  /mix/i.test(sh.title) || (sh.items.length > 0 && sh.items.filter((i) => MIX_ID.test(i.id) || MIX_ID.test(i.playlistId ?? '')).length >= sh.items.length / 2);
// Explore shelves that the shortcut buttons above already open.
const SHORTCUT_SHELF = /new (albums|releases|singles)|mood|genre|podcast|chart/i;

/** Mix shelves from the home feed (a few pages deep), then Explore minus what the shortcuts cover; no item shown twice. */
async function mixesFeed(): Promise<Shelf[]> {
  const [h, ex] = await Promise.all([home().catch(() => null), explore().catch(() => null)]);
  if (!h && !ex) throw new Error('Could not load mixes');
  const fromHome: Shelf[] = [...(h?.shelves ?? [])];
  let next = h?.next;
  for (let page = 0; next && page < 3; page++) {
    const n = await next().catch(() => null);
    if (!n) break;
    fromHome.push(...n.shelves);
    next = n.next;
  }
  const picked = [...fromHome.filter(isMixShelf), ...(ex?.shelves ?? []).filter((sh) => !SHORTCUT_SHELF.test(sh.title))];
  const seen = new Set<string>();
  const titles = new Set<string>();
  const out: Shelf[] = [];
  for (const sh of picked) {
    const key = sh.title.toLowerCase();
    if (titles.has(key)) continue;
    const items = sh.items.filter((i) => !seen.has(i.id));
    if (items.length < 2) continue;
    items.forEach((i) => seen.add(i.id));
    titles.add(key);
    out.push({ ...sh, items });
  }
  return out;
}

export default function Mixes() {
  const insets = useSafeAreaInsets();
  const { data: shelves, error: err, reload: load } = useLoad<Shelf[]>(mixesFeed, []);
  // "Made for you": radios seeded from what this phone has played most (local only).
  const now = useNow(3_600_000);
  const seeds = useMemo(() => mostPlayed(now - 30 * DAY, 8), [now]);
  const [scrollY] = useState(() => new Animated.Value(0));
  const scroller = useRef<ScrollViewInstance>(null);
  useScrollToTopOnRetap('mixes', scroller);

  return (
    <View style={{ flex: 1, backgroundColor: C.ink }}>
      <Animated.ScrollView
        ref={scroller}
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: 160 }}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true, listener: onTabScroll })}
        scrollEventThrottle={16}>
        <LinearGradient colors={['rgba(61,220,151,.22)', 'rgba(6,6,10,0)']} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 360 }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 8 }}>
          <Text accessibilityRole="header" style={{ color: C.text, fontSize: 34, fontWeight: '800', flex: 1 }}>{tr('Mixes')}</Text>
          <IconButton name="radio" label={tr('Build a radio')} onPress={() => router.push('/radio')} />
        </View>

        <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 16, marginTop: 14 }}>
          <Shortcut icon="chart.bar.fill" title={tr('Charts')} onPress={() => router.push('/charts')} />
          <Shortcut icon="sparkle" title={tr('New releases')} onPress={() => router.push('/new-releases')} />
        </View>
        <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 16, marginTop: 10 }}>
          <Shortcut icon="square.grid.2x2.fill" title={tr('Moods & genres')} onPress={() => router.push('/explore')} />
          <Shortcut icon="mic.fill" title={tr('Podcasts')} onPress={() => router.push('/podcasts')} />
        </View>

        {seeds.length ? (
          <View>
            <SectionTitle title={tr('Made for you')} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}>
              {seeds.map((t, i) => (
                <Pressable key={t.id} onPress={() => playRadio(t)} style={{ width: 150 }} accessibilityRole="button" accessibilityLabel={tr('Mix based on {title}', { title: t.title })}>
                  <View>
                    <Art uri={t.thumb} size={150} radius={16} />
                    <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,.7)']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 70, borderRadius: 16, justifyContent: 'flex-end', padding: 10 }}>
                      <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>{tr('Mix {n}', { n: i + 1 })}</Text>
                    </LinearGradient>
                  </View>
                  <Text numberOfLines={2} style={{ color: C.text2, fontSize: 12, marginTop: 6 }}>{tr('{title} · {artistNames} and more', { title: t.title, artistNames: artistNames(t.artists) })}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {err && !shelves ? <ErrorView error={err} retry={load} /> : null}
        {!shelves && !err ? <Loading /> : null}
        {shelves?.map((sh, i) => <ShelfView key={sh.title + i} shelf={sh} onMore={sh.browseId ? () => router.push({ pathname: '/mood', params: { id: sh.browseId!, params: sh.params ?? '', title: sh.title } }) : undefined} />)}
      </Animated.ScrollView>
      <CollapsingTitle title={tr('Mixes')} scrollY={scrollY} />
    </View>
  );
}

function Shortcut({ icon, title, onPress }: { icon: string; title: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => ({ flex: 1, height: 56, borderRadius: 16, backgroundColor: C.card, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, opacity: pressed ? 0.7 : 1 })} accessibilityRole="button">
      <Icon name={icon} size={18} color={C.roseSoft} />
      <Text style={{ color: C.text, fontWeight: '700', fontSize: 15 }} numberOfLines={1}>{title}</Text>
    </Pressable>
  );
}
