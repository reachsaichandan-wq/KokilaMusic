import { router } from 'expo-router';
import { useContext, useEffect, useId } from 'react';

import { VideoAccessory } from '@/components/video-accessory';
import { openVideoById, useVideo } from '@/lib/video';
import { Alert, FlatList, Modal, Platform, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { Text } from '@/components/text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';

import { C, MOOD_COLORS } from '@/constants/theme';
import { getSong, isLiked, localPlaylists } from '@/lib/db';
import { addToPlaylistSynced, createPlaylistSynced, likeSong } from '@/lib/sync';
import { download, removeDownload } from '@/lib/downloads';
import { addToQueue, playQueue, playRadio, togglePlay, next, usePlayer } from '@/lib/player';
import { suggest, useTogether } from '@/lib/together';
import { artistNames, itemToTrack, type Item, type Shelf, type Track } from '@/lib/types';

import { Art, Button, Card, Glass, Icon, IconButton, MoodTile, SectionTitle, SongRow, T, openItem } from './ui';

import { tr } from '@/lib/i18n';
import { InTabContext, openPage } from '@/lib/tab-chrome';
// ── shelf renderer (Home, Artist, Explore, Mood) ─────────────────────────

export function ShelfView({ shelf, onMore }: { shelf: Shelf; onMore?: () => void }) {
  const tracks = shelf.items.filter((i) => i.kind === 'song' || i.kind === 'video').map(itemToTrack);
  if (shelf.layout === 'chips') {
    return (
      <View>
        <SectionTitle title={shelf.title} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 10 }}>
          {chunk(shelf.items, 3).map((col, ci) => (
            <View key={ci} style={{ gap: 10 }}>
              {col.map((m, i) => <MoodTile key={m.id + i} item={m} width={160} color={MOOD_COLORS[(ci * 3 + i) % MOOD_COLORS.length]} />)}
            </View>
          ))}
        </ScrollView>
      </View>
    );
  }
  if (shelf.layout === 'list') {
    return (
      <View>
        {/* Main.dc.html Quick picks: eyebrow, title, Play all pill, 4-row pages that peek. */}
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 16, marginTop: 22, marginBottom: 8 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            {shelf.subtitle ? <Text numberOfLines={1} style={{ color: C.text2, fontSize: 12, fontWeight: '600' }}>{shelf.subtitle}</Text> : null}
            <Text numberOfLines={1} style={{ color: C.text, fontSize: 22, fontWeight: '800', letterSpacing: -0.4 }}>{shelf.title}</Text>
          </View>
          {tracks.length ? (
            <Pressable onPress={() => playQueue(tracks, 0, shelf.title)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,.12)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,.2)' }} accessibilityRole="button" accessibilityLabel={tr('Play all {title}', { title: shelf.title })}>
              <Icon name="play.fill" size={12} color={C.text} />
              <Text style={{ color: C.text, fontSize: 13, fontWeight: '700' }}>{tr('Play all')}</Text>
            </Pressable>
          ) : null}
          {shelf.browseId && onMore ? <Pressable onPress={onMore} hitSlop={8} style={{ marginLeft: 12 }}><Text style={{ color: C.roseSoft, fontWeight: '600', fontSize: 15 }}>{tr('More')}</Text></Pressable> : null}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={322} decelerationRate="fast">
          {chunk(shelf.items, 4).map((col, ci) => (
            <View key={ci} style={{ width: 322 }}>
              {col.map((it) => {
                const t = itemToTrack(it);
                return <SongRow key={it.id} track={t} onPress={() => playQueue(tracks, Math.max(0, tracks.findIndex((x) => x.id === t.id)), shelf.title)} onMore={() => openActions(t)} />;
              })}
            </View>
          ))}
        </ScrollView>
      </View>
    );
  }
  return (
    <View>
      <SectionTitle title={shelf.title} action={shelf.browseId ? tr('More') : undefined} onAction={onMore} />
      <FlatList
        horizontal
        data={shelf.items}
        keyExtractor={(i, idx) => i.id + idx}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}
        renderItem={({ item }) => (
          <Card
            item={item}
            onPress={item.kind === 'video' ? () => openVideo(item) : item.kind === 'song' ? () => playRadio(itemToTrack(item)) : undefined}
            onLongPress={item.kind === 'song' || item.kind === 'video' ? () => openActions(itemToTrack(item)) : undefined}
          />
        )}
      />
    </View>
  );
}

export function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

// ── track action sheet ────────────────────────────────────────────────────

export interface SheetAction { icon: string; label: string; run: () => void; danger?: boolean }
const useSheet = create<{ track?: Track; extra?: SheetAction[]; playlistPicker?: Track[] }>(() => ({}));
/** Song actions sheet; `extra` rows (the player's speed, comments…) go on top. */
/** Videos open in the video player; songs keep playing as audio. */
export const openVideo = (i: { id: string; title: string; thumb?: string; artists?: { name: string }[]; subtitle?: string }) =>
  openVideoById({ id: i.id, title: i.title, author: i.artists?.map((a) => a.name).join(', ') || i.subtitle || '', thumb: i.thumb ?? '' });

export const openActions = (track: Track, extra?: SheetAction[]) => useSheet.setState({ track, extra });
export const openPlaylistPicker = (tracks: Track[]) => useSheet.setState({ playlistPicker: tracks, track: undefined });

/** Hosts that can show the song menu, newest last. */
const useHosts = create<{ ids: string[] }>(() => ({ ids: [] }));

/**
 * The song menu and playlist picker. iOS can't present a Modal from a screen that another modal
 * (the player, the queue sheet) is covering, so those screens mount their own host; only the
 * newest mounted host shows the menu.
 */
export function TrackActionsHost() {
  const id = useId();
  useEffect(() => {
    useHosts.setState((s) => ({ ids: [...s.ids, id] }));
    return () => useHosts.setState((s) => ({ ids: s.ids.filter((x) => x !== id) }));
  }, [id]);
  const top = useHosts((s) => s.ids[s.ids.length - 1] === id);
  const sheet = useSheet();
  const track = top ? sheet.track : undefined;
  const extra = sheet.extra;
  const playlistPicker = top ? sheet.playlistPicker : undefined;
  const liked = track ? isLiked(track.id) : false;
  const room = useTogether((s) => s.status);
  const close = () => useSheet.setState({ track: undefined, extra: undefined });

  const acts: SheetAction[] = track
    ? [
        ...(extra ?? []),
        { icon: 'text.line.first.and.arrowtriangle.forward', label: tr('Play next'), run: () => addToQueue([track], true) },
        { icon: 'text.append', label: tr('Add to queue'), run: () => addToQueue([track], false) },
        { icon: 'dot.radiowaves.left.and.right', label: tr('Start radio'), run: () => playRadio(track) },
        { icon: liked ? 'heart.slash' : 'heart', label: liked ? tr('Remove from Favorites') : tr('Add to Favorites'), run: () => likeSong(track, !liked) },
        { icon: 'music.note.list', label: tr('Add to playlist'), run: () => useSheet.setState({ playlistPicker: [track] }) },
        getSong(track.id)?.downloadState === 'done'
          ? { icon: 'checkmark.circle.fill', label: tr('Remove download'), run: () => removeDownload(track.id) }
          : { icon: 'arrow.down.circle', label: tr('Download'), run: () => download(track) },
        ...(track.artists[0]?.id ? [{ icon: 'person', label: tr('Go to {name}', { name: track.artists[0].name }), run: () => openPage({ pathname: '/artist/[id]', params: { id: track.artists[0].id! } }) }] : []),
        ...(track.album?.id ? [{ icon: 'square.stack', label: tr('Go to album'), run: () => openPage({ pathname: '/album/[id]', params: { id: track.album!.id! } }) }] : []),
        ...(room === 'in_room' ? [{ icon: 'person.2', label: tr('Suggest to room'), run: () => suggest(track) }] : []),
        { icon: 'moon', label: tr('Sleep timer'), run: () => router.push('/sleep') },
        { icon: 'square.and.arrow.up', label: tr('Share'), run: () => Share.share({ message: `${track.title} · ${artistNames(track.artists)}\nhttps://music.youtube.com/watch?v=${track.id}` }) },
        { icon: 'trash', label: tr('Remove download'), run: () => removeDownload(track.id), danger: true },
      ]
    : [];

  return (
    <>
      <Modal visible={!!track} transparent animationType="slide" onRequestClose={close}>
        <Pressable style={st.backdrop} onPress={close} accessibilityLabel={tr('Close')} />
        {track ? (
          <Glass style={st.sheet}>
            <View style={st.grabber} />
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center', marginBottom: 8 }}>
              <Art uri={track.thumb} size={52} radius={8} />
              <View style={{ flex: 1 }}>
                <T v="headline" lines={1}>{track.title}</T>
                <T v="sub" lines={1}>{artistNames(track.artists)}</T>
              </View>
            </View>
            <ScrollView style={{ maxHeight: 460 }}>
              {acts.map((a) => (
                <Pressable key={a.label} style={st.act} onPress={() => { close(); setTimeout(a.run, 50); }} accessibilityRole="button">
                  <Icon name={a.icon} size={20} color={a.danger ? C.danger : C.text} />
                  <Text style={{ color: a.danger ? C.danger : C.text, fontSize: 16, fontWeight: '600' }}>{a.label}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </Glass>
        ) : null}
      </Modal>
      <PlaylistPicker tracks={playlistPicker} onClose={() => useSheet.setState({ playlistPicker: undefined })} />
    </>
  );
}

function PlaylistPicker({ tracks, onClose }: { tracks?: Track[]; onClose: () => void }) {
  const lists = tracks ? localPlaylists() : [];
  const add = (id: string, name: string) => {
    addToPlaylistSynced(id, tracks!);
    onClose();
    Alert.alert(tr('Added'), tracks!.length > 1 ? tr('{count} songs added to {name}', { count: tracks!.length, name }) : tr('1 song added to {name}', { name }));
  };
  const created = (name: string) => {
    createPlaylistSynced(name, undefined, tracks!);
    onClose();
    Alert.alert(tr('Created'), tracks!.length > 1 ? tr('{name} with {count} songs', { name, count: tracks!.length }) : tr('{name} with 1 song', { name }));
  };
  return (
    <Modal visible={!!tracks} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={st.backdrop} onPress={onClose} />
      <Glass style={st.sheet}>
        <View style={st.grabber} />
        <T v="title" style={{ marginBottom: 10 }}>{tr('Add to playlist')}</T>
        <Pressable
          style={st.act}
          onPress={() =>
            Alert.prompt?.(tr('New playlist'), tr('Name'), (name) => { if (name) created(name); }) ?? created(tr('My playlist'))
          }>
          <Icon name="plus" size={20} color={C.rose} />
          <Text style={{ color: C.rose, fontSize: 16, fontWeight: '700' }}>{tr('New playlist')}</Text>
        </Pressable>
        <ScrollView style={{ maxHeight: 380 }}>
          {lists.map((p) => (
            <Pressable key={p.id} style={st.act} onPress={() => add(p.id, p.name)}>
              <Art uri={p.thumb} size={40} radius={6} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: C.text, fontSize: 16, fontWeight: '600' }}>{p.name}</Text>
                <Text style={{ color: C.text2, fontSize: 13 }}>{tr('{count} songs', { count: p.count })}</Text>
              </View>
            </Pressable>
          ))}
        </ScrollView>
      </Glass>
    </Modal>
  );
}

// ── mini player (tab bar accessory and floating) ──────────────────────────

export function MiniPlayer({ compact }: { compact?: boolean }) {
  const cur = usePlayer((s) => s.current);
  const playing = usePlayer((s) => s.playing);
  const buffering = usePlayer((s) => s.buffering);
  const pos = usePlayer((s) => s.position);
  const dur = usePlayer((s) => s.duration);
  const err = usePlayer((s) => s.error);
  if (!cur) return null;
  return (
    <Pressable onPress={() => router.push('/player')} style={[st.mini, compact && { paddingHorizontal: 8 }]} accessibilityLabel={tr('Now playing {title}', { title: cur.title })}>
      <Art uri={cur.thumb} size={compact ? 28 : 38} radius={compact ? 6 : 8} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: C.text, fontSize: 14, fontWeight: '700' }}>{cur.title}</Text>
        {!compact ? <Text numberOfLines={1} style={{ color: err ? C.danger : C.text2, fontSize: 12 }}>{err ?? artistNames(cur.artists)}</Text> : null}
      </View>
      <IconButton glass={false} label={playing ? tr('Pause') : tr('Play')} name={buffering ? 'hourglass' : playing ? 'pause.fill' : 'play.fill'} onPress={togglePlay} />
      {!compact ? <IconButton glass={false} label={tr('Next')} name="forward.fill" onPress={next} /> : null}
      {!compact && dur > 0 ? <View style={[st.miniProg, { width: `${Math.min(100, (pos / dur) * 100)}%` }]} /> : null}
    </Pressable>
  );
}

/** Mini player for stacked screens that sit above the tab bar. */
export function FloatingMini() {
  // Inside a tab the tab bar already carries the mini player.
  const inTab = useContext(InTabContext);
  const cur = usePlayer((s) => s.current);
  const video = useVideo((s) => !!s.id);
  const insets = useSafeAreaInsets();
  // An open video replaces the music mini. Android docks the video's own bar; iOS shows it here.
  if (inTab) return null;
  if (video && Platform.OS === 'ios') {
    return (
      <View style={[st.floatWrap, { bottom: Math.max(18, insets.bottom + 10) }]} pointerEvents="box-none">
        <Glass interactive float style={{ borderRadius: 29, height: 58, justifyContent: 'center' }}>
          <VideoAccessory />
        </Glass>
      </View>
    );
  }
  if (!cur || video) return null;
  // Sits above Android's navigation bar (gesture pill or 3-button bar), same as the tab bar's mini.
  return (
    <View style={[st.floatWrap, { bottom: Math.max(18, insets.bottom + 10) }]} pointerEvents="box-none">
      <Glass interactive float style={{ borderRadius: 29, height: 58 }}>
        <MiniPlayer />
      </Glass>
    </View>
  );
}

export function PlayAllBar({ tracks, title, onDownload }: { tracks: Track[]; title: string; onDownload?: () => void }) {
  return (
    <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 16, marginTop: 16 }}>
      <Button style={{ flex: 1 }} label={tr('Play')} icon="play.fill" onPress={() => playQueue(tracks, 0, title)} disabled={!tracks.length} />
      <Button style={{ flex: 1 }} kind="glass" label={tr('Shuffle')} icon="shuffle" onPress={() => playQueue(tracks, 0, title, { shuffle: true })} disabled={!tracks.length} />
      {onDownload ? <IconButton name="arrow.down.circle" label={tr('Download all')} onPress={onDownload} /> : null}
    </View>
  );
}

export const st = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,.45)' },
  sheet: { position: 'absolute', left: 8, right: 8, bottom: 8, borderRadius: 34, padding: 16, paddingBottom: 26, backgroundColor: 'rgba(28,26,34,.92)', overflow: 'hidden' },
  grabber: { width: 36, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,.35)', alignSelf: 'center', marginBottom: 12 },
  act: { height: 52, flexDirection: 'row', alignItems: 'center', gap: 14 },
  mini: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, height: '100%', minHeight: 48 },
  miniProg: { position: 'absolute', left: 0, bottom: 0, height: 2, backgroundColor: C.rose },
  floatWrap: { position: 'absolute', left: 12, right: 12, bottom: 24, height: 58 },
});

export { openItem };
export type { Item };
