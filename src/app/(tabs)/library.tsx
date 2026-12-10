import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert, Animated, Pressable, RefreshControl, View, type ScrollViewInstance } from 'react-native';
import { Progressive } from '@/components/progressive';
import { Text } from '@/components/text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ArtBackdrop } from '@/components/backdrop';
import { CollapsingTitle } from '@/components/collapsing-title';
import { openActions, openPlaylistPicker } from '@/components/media';
import { Art, Button, ChipRow, Empty, Icon, IconButton, SongRow, openItem, subtitleOf } from '@/components/ui';
import { C } from '@/constants/theme';
import { downloadedSongs, historyByDay, likedSongs, localPlaylists, savedItems, type LocalPlaylist } from '@/lib/db';
import { downloadAll, markDownloadsSeen, removeDownload, useDownloads } from '@/lib/downloads';
import { playQueue } from '@/lib/player';
import { likeSong, syncLibrary, useSync, ytHistoryCache } from '@/lib/sync';
import { useSettings } from '@/lib/settings';
import type { Track } from '@/lib/types';
import { onTabScroll, useScrollToTopOnRetap } from '@/lib/tab-chrome';

import { tr } from '@/lib/i18n';
const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString();
};

const TABS = ['Playlists', 'Songs', 'Downloads', 'Albums', 'Artists', 'History'] as const;
type Tab = (typeof TABS)[number];

export default function Library() {
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>('Playlists');
  const [tick, setTick] = useState(0);
  const dlVersion = useDownloads((s) => s.version);
  const sync = useSync();
  const signedIn = useSettings((x) => !!x.signedInName);
  useFocusEffect(useCallback(() => setTick((t) => t + 1), []));
  // Opening the Library clears the tab's "new downloads" badge, and keeps it clear while it is open.
  useFocusEffect(
    useCallback(() => {
      markDownloadsSeen();
      return useDownloads.subscribe((s) => {
        if (s.unseen) markDownloadsSeen();
      });
    }, []),
  );
  const [scrollY] = useState(() => new Animated.Value(0));
  const scroller = useRef<ScrollViewInstance>(null);
  useScrollToTopOnRetap('library', scroller);

  return (
    <View style={{ flex: 1, backgroundColor: C.ink }}>
      <Animated.ScrollView
        ref={scroller}
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: 160 }}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true, listener: onTabScroll })}
        scrollEventThrottle={16}
        refreshControl={signedIn ? <RefreshControl tintColor={C.roseSoft} refreshing={sync.running} onRefresh={() => syncLibrary()} /> : undefined}>
        <ArtBackdrop />
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 8 }}>
          <Text accessibilityRole="header" style={{ color: C.text, fontSize: 34, fontWeight: '800', flex: 1 }}>{tr('Library')}</Text>
          <IconButton name="clock" label={tr('History')} onPress={() => router.push('/history')} />
          <IconButton name="chart.bar.xaxis" label={tr('Your stats')} onPress={() => router.push('/wrapped')} />
          <IconButton name="plus" label={tr('New playlist')} onPress={() => router.push('/new-playlist')} />
          <IconButton name="gearshape" label={tr('Settings')} onPress={() => router.push('/settings')} />
        </View>

        {signedIn ? (
          <Pressable onPress={() => !sync.running && syncLibrary()} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, marginTop: 6 }} accessibilityRole="button" accessibilityLabel={tr('Sync with YouTube Music')}>
            <Icon name="arrow.triangle.2.circlepath" size={13} color={sync.error ? C.danger : C.text2} />
            <Text style={{ color: sync.error ? C.danger : C.text2, fontSize: 13 }} numberOfLines={1}>
              {sync.running ? tr('Syncing {n} with YouTube Music…', { n: sync.step?.toLowerCase() ?? '' }) : sync.last ? (sync.error ? tr('Synced with YouTube Music · {ago} · some parts failed', { ago: ago(sync.last) }) : tr('Synced with YouTube Music · {ago}', { ago: ago(sync.last) })) : tr('Tap to sync with YouTube Music')}
            </Text>
          </Pressable>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 16, marginTop: 16 }}>
          <Tile icon="heart.fill" color="#FF5C7A" title={tr('Liked')} sub={tr('{length} songs', { length: likedSongs().length })} onPress={() => router.push({ pathname: '/collection/[kind]', params: { kind: 'liked' } })} />
          <Tile icon="arrow.down.circle.fill" color="#3DDC97" title={tr('Downloads')} sub={tr('{length} songs', { length: downloadedSongs().length })} onPress={() => router.push('/downloads')} />
        </View>
        <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 16, marginTop: 10 }}>
          <Tile icon="flame.fill" color="#FFB347" title={tr('Most played')} sub={tr('Last 30 days')} onPress={() => router.push({ pathname: '/collection/[kind]', params: { kind: 'top' } })} />
          <Tile icon="person.2.fill" color="#7C5CFF" title={tr('Listen Together')} sub={tr('Rooms')} onPress={() => router.push('/together')} />
        </View>

        <View style={{ marginTop: 18, marginBottom: 6 }}>
          <ChipRow items={[...TABS]} active={tab} onSelect={(t) => setTab(t as Tab)} />
        </View>
        <Body key={tab + tick + dlVersion + (sync.last ?? 0)} tab={tab} />
      </Animated.ScrollView>
      <CollapsingTitle title={tr('Library')} scrollY={scrollY} />
    </View>
  );
}

function Tile({ icon, color, title, sub, onPress }: { icon: string; color: string; title: string; sub: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => ({ flex: 1, height: 74, borderRadius: 18, backgroundColor: C.card, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10, opacity: pressed ? 0.7 : 1 })} accessibilityRole="button" accessibilityLabel={title}>
      <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} size={20} color="#fff" /></View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: C.text, fontWeight: '700', fontSize: 15 }} numberOfLines={1}>{title}</Text>
        <Text style={{ color: C.text2, fontSize: 12 }} numberOfLines={1}>{sub}</Text>
      </View>
    </Pressable>
  );
}

function Body({ tab }: { tab: Tab }) {
  switch (tab) {
    case 'Playlists': return <Playlists />;
    case 'Songs': return <Tracks kind="liked" list={likedSongs()} title={tr('Liked songs')} empty={tr('Songs you like show up here.')} />;
    case 'Downloads': return <Tracks kind="downloads" list={downloadedSongs()} title={tr('Downloads')} empty={tr('Downloaded songs play offline.')} />;
    case 'Albums': return <Saved kind="album" />;
    case 'Artists': return <Saved kind="artist" />;
    case 'History': return <History />;
  }
}

function Playlists() {
  const local = localPlaylists();
  const mirrored = new Set(local.map((p) => p.ytId).filter(Boolean));
  const saved = savedItems('playlist').filter((i) => !mirrored.has(i.id));
  if (!local.length && !saved.length) return <Empty icon="music.note.list" title={tr('No playlists yet')} body={tr('Create one, or save playlists from YouTube Music.')} />;
  return (
    <View>
      {local.map((p: LocalPlaylist) => (
        <ListRow key={p.id} thumb={p.thumb} title={p.name} sub={tr('{n} · {count} songs', { n: p.ytId ? 'YouTube Music' : tr('On this phone'), count: p.count })} onPress={() => router.push({ pathname: '/playlist/[id]', params: { id: p.id } })} />
      ))}
      {saved.map((i) => <ListRow key={i.id} thumb={i.thumb} title={i.title} sub={i.subtitle ?? tr('Playlist')} onPress={() => openItem(i)} />)}
    </View>
  );
}

function Saved({ kind }: { kind: 'album' | 'artist' }) {
  const items = savedItems(kind);
  if (!items.length) return <Empty icon={kind === 'album' ? 'square.stack' : 'music.mic'} title={tr('No saved {kind}s', { kind: kind })} body={tr('Tap Save on an {kind} page to keep it here.', { kind: kind })} />;
  return <View>{items.map((i) => <ListRow key={i.id} thumb={i.thumb} round={kind === 'artist'} title={i.title} sub={subtitleOf(i) || kind} onPress={() => openItem(i)} />)}</View>;
}

/** LibrarySelect.dc.html: tap Select, pick songs, then act on all of them at once. */
function Tracks({ list, title, empty, kind }: { list: Track[]; title: string; empty: string; kind: 'liked' | 'downloads' }) {
  const [sel, setSel] = useState<Set<string> | null>(null);
  const [, bump] = useState(0);
  if (!list.length) return <Empty title={tr('No {toLowerCase}', { toLowerCase: title.toLowerCase() })} body={empty} />;
  const picked = sel ? list.filter((t) => sel.has(t.id)) : [];
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const remove = () => {
    Alert.alert(kind === 'liked' ? tr('Unlike {length} songs?', { length: picked.length }) : tr('Delete {length} downloads?', { length: picked.length }), undefined, [
      { text: tr('Cancel'), style: 'cancel' },
      { text: kind === 'liked' ? tr('Unlike') : tr('Delete'), style: 'destructive', onPress: () => {
        picked.forEach((t) => (kind === 'liked' ? likeSong(t, false) : removeDownload(t.id)));
        setSel(null); bump((x) => x + 1);
      } },
    ]);
  };
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, height: 44, gap: 10 }}>
        {sel ? (
          <>
            <Pressable onPress={() => setSel(null)} accessibilityRole="button"><Text style={{ color: C.roseSoft, fontSize: 15, fontWeight: '600' }}>{tr('Cancel')}</Text></Pressable>
            <Text style={{ color: C.text, fontSize: 15, fontWeight: '700', flex: 1, textAlign: 'center' }}>{tr('{size} selected', { size: sel.size })}</Text>
            <Pressable onPress={() => setSel(sel.size === list.length ? new Set() : new Set(list.map((t) => t.id)))} accessibilityRole="button">
              <Text style={{ color: C.roseSoft, fontSize: 15, fontWeight: '600' }}>{sel.size === list.length ? tr('Select none') : tr('Select all')}</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Text style={{ color: C.text2, fontSize: 14, flex: 1 }}>{tr('{length} songs', { length: list.length })}</Text>
            <Pressable onPress={() => setSel(new Set())} accessibilityRole="button"><Text style={{ color: C.roseSoft, fontSize: 15, fontWeight: '600' }}>{tr('Select')}</Text></Pressable>
          </>
        )}
      </View>
      {sel && sel.size ? (
        <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingBottom: 8 }}>
          <Button kind="glass" icon="music.note.list" label={tr('Add to playlist')} onPress={() => openPlaylistPicker(picked)} />
          {kind === 'liked' ? <Button kind="glass" icon="arrow.down.circle" label={tr('Download')} onPress={() => { downloadAll(picked); setSel(null); }} /> : null}
          <Button kind="danger" icon="trash" label={kind === 'liked' ? tr('Unlike') : tr('Delete')} onPress={remove} />
        </View>
      ) : null}
      <Progressive items={list} render={(t, i) => (
        <SongRow
          key={t.id}
          track={t}
          onPress={sel ? () => toggle(t.id) : () => playQueue(list, i, title)}
          onMore={sel ? undefined : () => openActions(t)}
          right={sel ? <Icon name={sel.has(t.id) ? 'checkmark.circle.fill' : 'circle'} size={24} color={sel.has(t.id) ? C.rose : C.text3} /> : undefined}
        />
      )} />
    </View>
  );
}

function History() {
  const yt = ytHistoryCache();
  const [src, setSrc] = useState<'phone' | 'youtube'>('phone');
  return (
    <View>
      {yt.length ? <ChipRow items={['This phone', 'YouTube Music']} active={src === 'phone' ? 'This phone' : 'YouTube Music'} onSelect={(x) => setSrc(x === 'This phone' ? 'phone' : 'youtube')} /> : null}
      {src === 'youtube' ? <YtHistory days={yt} /> : <PhoneHistory />}
    </View>
  );
}

function YtHistory({ days }: { days: { day: string; tracks: Track[] }[] }) {
  return (
    <View>
      {days.map((d) => (
        <View key={d.day}>
          <Text style={{ color: C.roseSoft, fontWeight: '700', marginLeft: 16, marginTop: 16, marginBottom: 4 }}>{d.day}</Text>
          {d.tracks.map((t, i) => <SongRow key={t.id + i} track={t} onPress={() => playQueue(d.tracks, i, 'History')} onMore={() => openActions(t)} />)}
        </View>
      ))}
    </View>
  );
}

function PhoneHistory() {
  const rows = historyByDay(200);
  if (!rows.length) return <Empty icon="clock" title={tr('No history')} body={tr('What you play is kept on this phone only.')} />;
  const today = new Date().toDateString();
  const dayOf = (ms: number) => new Date(ms).toDateString();
  return (
    <View>
      {rows.map((t, i) => {
        const day = dayOf(t.playedAt);
        const head = i === 0 || dayOf(rows[i - 1].playedAt) !== day ? day : null;
        return (
          <View key={t.id + t.playedAt}>
            {head ? <Text style={{ color: C.roseSoft, fontWeight: '700', marginLeft: 16, marginTop: 16, marginBottom: 4 }}>{head === today ? tr('Today') : head}</Text> : null}
            <SongRow track={t} onPress={() => playQueue(rows, i, 'History')} onMore={() => openActions(t)} />
          </View>
        );
      })}
    </View>
  );
}

function ListRow({ thumb, title, sub, onPress, round }: { thumb?: string; title: string; sub: string; onPress: () => void; round?: boolean }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => ({ height: 68, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, opacity: pressed ? 0.7 : 1 })} accessibilityRole="button" accessibilityLabel={title}>
      <Art uri={thumb} size={52} radius={10} round={round} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: C.text, fontSize: 16, fontWeight: '600' }}>{title}</Text>
        <Text numberOfLines={1} style={{ color: C.text2, fontSize: 13 }}>{sub}</Text>
      </View>
      <Icon name="chevron.right" size={13} color={C.text3} />
    </Pressable>
  );
}

