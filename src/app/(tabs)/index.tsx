import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Animated, Pressable, RefreshControl, ScrollView, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import { Text } from '@/components/text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { ArtBackdrop } from '@/components/backdrop';
import { ShelfView } from '@/components/media';
import { Art, openItem, BlurContent, BlurScope, Button, Chip, Empty, Floating, Glass, IconButton, Loading } from '@/components/ui';
import { C } from '@/constants/theme';
import { downloadedSongs, recentlyPlayed, savedItems } from '@/lib/db';
import { artistNames } from '@/lib/types';
import { useLoad } from '@/lib/hooks';
import { playQueue, usePlayer } from '@/lib/player';
import { useSettings } from '@/lib/settings';
import { onTabScroll, useScrollToTopOnRetap } from '@/lib/tab-chrome';
import { home, quickPicks, type HomeData } from '@/lib/yt/client';

import { tr } from '@/lib/i18n';
const KIND_LABEL: Record<string, string> = { artist: 'Artist', album: 'Album', playlist: 'Playlist', podcast: 'Podcast' };

const greeting = () => {
  const h = new Date().getHours();
  return h < 5 ? tr('Good night') : h < 12 ? tr('Good morning') : h < 18 ? tr('Good afternoon') : tr('Good evening');
};

export default function Home() {
  const insets = useSafeAreaInsets();
  const name = useSettings((s) => s.signedInName);
  const [chip, setChip] = useState<string | undefined>();
  const [loadingMore, setLoadingMore] = useState(false);
  const recent = recentlyPlayed(12);
  // Refetch when the account or region changes (sign in, sign out, language).
  const ver = useSettings((x) => `${x.signedInName}|${x.language}|${x.location}`);
  const { data, error, loading, reload, set: setData } = useLoad<HomeData>(() => home(chip), [chip, ver]);
  const ytListenAgainShelf = data?.shelves.find((x) => /listen again/i.test(x.title));
  const ytListenAgain = !!ytListenAgainShelf;
  // Radio seed: your last finished song, else what's playing, else YouTube's Listen again, else the
  // first song in your own home feed. Trending is only for a feed with no songs at all, or the picks
  // have nothing to do with what you listen to.
  const playing = usePlayer((x) => x.current?.id);
  const isTrack = (i: { kind: string }) => i.kind === 'song' || i.kind === 'video';
  const seed = recent[0]?.id ?? playing ?? ytListenAgainShelf?.items.find(isTrack)?.id ?? data?.shelves.flatMap((x) => x.items).find(isTrack)?.id;
  const ytQuick = data?.shelves.find((x) => /quick picks/i.test(x.title));
  // Quick picks are for signed-in listeners only. If YouTube's feed lacks them, build them from a radio.
  const guest = !name;
  const { data: localQuick } = useLoad(() => (guest || chip || !data || ytQuick ? Promise.resolve(null) : quickPicks(seed)), [guest, chip, !!data, !!ytQuick, ver]);
  const quick = guest ? undefined : (ytQuick ?? localQuick ?? undefined);
  const saved = savedItems().slice(0, 8);
  const rest = (data?.shelves ?? []).filter((x) => x !== quick && x !== ytQuick);
  const backdrop = recent[0]?.thumb ?? data?.shelves[0]?.items[0]?.thumb;
  // Keep the chip row from the first unfiltered load so it doesn't vanish while a chip loads.
  const [chips, setChips] = useState<HomeData['chips']>([]);
  if (!chip && data?.chips.length && chips !== data.chips) setChips(data.chips);

  const [scrollY] = useState(() => new Animated.Value(0));
  const scroller = useRef<ScrollViewInstance>(null);
  useScrollToTopOnRetap('index', scroller);
  // The floating header's real height (greeting + chips + its 26pt fade). Content starts right under
  // the chips: minus the fade, plus a 14pt gap, minus the first shelf's own 22pt top margin.
  const [headerH, setHeaderH] = useState(0);
  const contentTop = headerH ? headerH - 26 + 14 - 22 : insets.top + 118;
  const headerBg = scrollY.interpolate({ inputRange: [0, 140], outputRange: [0, 1], extrapolate: 'clamp' });
  const more = async () => {
    if (!data?.next || loadingMore) return;
    setLoadingMore(true);
    try {
      const n = await data.next();
      setData({ chips: data.chips, shelves: [...data.shelves, ...n.shelves], next: n.next });
    } catch { /* ignore */ }
    setLoadingMore(false);
  };

  return (
    <BlurScope>
    <View style={{ flex: 1, backgroundColor: C.ink }}>
      <BlurContent>
      <Animated.ScrollView
        ref={scroller}
        contentContainerStyle={{ paddingTop: contentTop, paddingBottom: 160 }}
        refreshControl={<RefreshControl tintColor={C.roseSoft} refreshing={false} onRefresh={reload} />}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: false,
          listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
            onTabScroll(e);
            const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
            if (layoutMeasurement.height + contentOffset.y > contentSize.height - 800) more();
          },
        })}
        scrollEventThrottle={16}>
        {/* Main.dc.html backdrop: blurred artwork, a pink-orange glow, fading into ink. */}
        <ArtBackdrop uri={backdrop} />

        {quick ? <ShelfView shelf={{ ...quick, subtitle: quick.subtitle ?? tr('Let’s start with a radio') }} /> : null}

        {!ytListenAgain && (recent.length || saved.length) ? (
          <View>
            <Text style={{ color: C.text, fontSize: 22, fontWeight: '800', letterSpacing: -0.4, marginHorizontal: 16, marginTop: 22, marginBottom: 10 }}>{tr('Listen again')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}>
              {recent.slice(0, 6).map((t, i) => (
                <Pressable key={t.id} onPress={() => playQueue(recent, i, tr('Listen again'))} style={{ width: 128 }} accessibilityRole="button" accessibilityLabel={t.title}>
                  <Art uri={t.thumb} size={128} radius={12} />
                  <Text numberOfLines={1} style={{ color: C.text, fontSize: 13, fontWeight: '700', marginTop: 6 }}>{t.title}</Text>
                  <Text numberOfLines={1} style={{ color: C.text2, fontSize: 12 }}>{tr('Song · {artistNames}', { artistNames: artistNames(t.artists) })}</Text>
                </Pressable>
              ))}
              {saved.map((it) => (
                <Pressable key={it.id} onPress={() => openItem(it)} style={{ width: 128 }} accessibilityRole="button" accessibilityLabel={it.title}>
                  <Art uri={it.thumb} size={128} radius={12} round={it.kind === 'artist'} />
                  <Text numberOfLines={1} style={{ color: C.text, fontSize: 13, fontWeight: '700', marginTop: 6, textAlign: it.kind === 'artist' ? 'center' : 'left' }}>{it.title}</Text>
                  <Text numberOfLines={1} style={{ color: C.text2, fontSize: 12, textAlign: it.kind === 'artist' ? 'center' : 'left' }}>{KIND_LABEL[it.kind] ?? tr('Saved')}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {error && !data ? <OfflineHome retry={reload} /> : null}
        {loading ? <Loading label={tr('Loading your home')} /> : null}
        {rest.map((sh, i) => (
          <ShelfView key={sh.title + i} shelf={sh} onMore={sh.browseId ? () => router.push({ pathname: '/mood', params: { id: sh.browseId!, params: sh.params ?? '', title: sh.title } }) : undefined} />
        ))}
        {data && !data.shelves.length ? <Empty title={tr('Nothing here yet')} body={tr('Play a few songs or sign in to get recommendations.')} /> : null}
        {loadingMore ? <Loading /> : null}
        {data && !data.next ? (
          <View style={{ padding: 24, alignItems: 'center' }}>
            <Button kind="glass" label={tr('Moods & genres, charts, new releases')} icon="sparkles" onPress={() => router.push('/explore')} />
          </View>
        ) : null}
      </Animated.ScrollView>
      </BlurContent>

      <Floating>
      <View onLayout={(e) => setHeaderH(Math.round(e.nativeEvent.layout.height))} style={{ position: 'absolute', left: 0, right: 0, top: 0, paddingTop: insets.top + 6, paddingBottom: 26 }}>
        {/* At the top the artwork backdrop runs up behind the header; scrolling, the header darkens so rows pass under it legibly. */}
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: headerBg }]}>
          <LinearGradient colors={['rgba(6,6,10,.98)', 'rgba(6,6,10,.96)', 'rgba(6,6,10,.9)', 'rgba(6,6,10,0)']} locations={[0, 0.7, 0.85, 1]} style={StyleSheet.absoluteFill} />
        </Animated.View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 }}>
          <Pressable onPress={() => router.push('/settings')} accessibilityLabel={tr('Account: {n}', { n: name || tr('Listener') })} style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Avatar />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ color: 'rgba(255,255,255,.62)', fontSize: 13, fontWeight: '500' }}>{greeting()}</Text>
              <Text style={{ color: C.text, fontSize: 22, fontWeight: '800', letterSpacing: -0.5 }} numberOfLines={1}>{name || tr('Listener')}</Text>
            </View>
          </Pressable>
          <IconButton name="bell" label={tr('Notifications')} onPress={() => router.push('/notifications')} />
          <IconButton name="plus" label={tr('Create')} onPress={() => router.push('/create')} />
        </View>
        {chips.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16, marginTop: 12 }}>
            <Chip label={tr('All')} active={!chip} onPress={() => setChip(undefined)} />
            {chips.map((c) => <Chip key={c.title} label={c.title} active={chip === c.title} onPress={() => setChip(chip === c.title ? undefined : c.title)} />)}
          </ScrollView>
        ) : null}
      </View>
      </Floating>
    </View>
    </BlurScope>
  );
}

/** HomeOffline.dc.html: shown when YouTube Music can't be reached; offers downloads instead. */
function OfflineHome({ retry }: { retry: () => void }) {
  const [tries, setTries] = useState(0);
  const songs = downloadedSongs().filter((x) => x.downloadState === 'done');
  return (
    <View style={{ paddingHorizontal: 16, marginTop: 20, gap: 18 }}>
      <Glass style={{ borderRadius: 26, padding: 20, gap: 10 }}>
        <Text style={{ color: C.text, fontSize: 22, fontWeight: '800' }}>{tries ? tr('Still offline') : tr('Can\'t connect')}</Text>
        <Text style={{ color: C.text2, fontSize: 15, lineHeight: 21 }}>{tr('Check your internet connection and try again, or listen to your downloaded music.')}</Text>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
          <Button label={tries ? tr('Try again ({tries})', { tries: tries }) : tr('Try again')} onPress={() => { setTries((t) => t + 1); retry(); }} />
          <Button kind="glass" label={tr('Go to downloads')} onPress={() => router.push('/downloads')} />
        </View>
      </Glass>
      {songs.length ? (
        <View>
          <Text style={{ color: C.text, fontSize: 22, fontWeight: '800', marginBottom: 10 }}>{tr('Downloaded')}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
            {songs.slice(0, 20).map((t, i) => (
              <Pressable key={t.id} onPress={() => playQueue(songs, i, 'Downloads')} style={{ width: 128 }}>
                <Art uri={t.thumb} size={128} radius={12} />
                <Text numberOfLines={1} style={{ color: C.text, fontSize: 13, fontWeight: '600', marginTop: 6 }}>{t.title}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}
