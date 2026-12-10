import { Progressive } from '@/components/progressive';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Share, View } from 'react-native';
import { Text as RNText } from '@/components/text';

import { Description, DetailScreen, matches, PosterDetail, PosterPlayRow, PosterTitle, TrackFilter } from '@/components/detail';
import { openActions } from '@/components/media';
import { C } from '@/constants/theme';
import { Button, Empty, ErrorView, IconButton, Loading, SongRow } from '@/components/ui';
import { addToPlaylist, createPlaylist, getPlaylist, isSaved, playlistSongs } from '@/lib/db';
import { deletePlaylistSynced, removeFromPlaylistSynced, renamePlaylistSynced, toggleSavedSynced } from '@/lib/sync';
import { downloadAll } from '@/lib/downloads';
import { useLoad } from '@/lib/hooks';
import { playQueue } from '@/lib/player';
import type { Page, Track } from '@/lib/types';
import { playlist } from '@/lib/yt/client';

import { tr } from '@/lib/i18n';
export default function PlaylistScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return id.startsWith('lp_') ? <LocalPlaylistView id={id} /> : <YouTubePlaylist id={id} />;
}

function YouTubePlaylist({ id }: { id: string }) {
  const { data: p, error: err, reload: load, set: setP } = useLoad<Page & { more?: () => Promise<Track[]> }>(() => playlist(id), [id]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [saved, setSaved] = useState(isSaved(id));

  const more2 = async () => {
    if (!p?.more || loadingMore) return;
    setLoadingMore(true);
    try {
      const extra = await p.more();
      setP({ ...p, tracks: [...p.tracks, ...extra], more: extra.length ? p.more : undefined });
    } catch {
      setP({ ...p, more: undefined });
    }
    setLoadingMore(false);
  };

  const [q, setQ] = useState<string | null>(null);

  const copyLocal = () => {
    if (!p) return;
    const lid = createPlaylist(p.title, p.description, id);
    addToPlaylist(lid, p.tracks);
    Alert.alert(tr('Copied'), tr('“{title}” is now a playlist on this phone.', { title: p.title }));
  };
  const more = () =>
    p &&
    Alert.alert(p.title, undefined, [
      { text: tr('Copy to my playlists'), onPress: copyLocal },
      { text: tr('Download all'), onPress: () => downloadAll(p.tracks) },
      { text: tr('Share'), onPress: () => Share.share({ message: `${p.title} https://music.youtube.com/playlist?list=${id}` }) },
      { text: tr('Cancel'), style: 'cancel' },
    ]);
  const shown = p ? p.tracks.filter((t) => matches(q ?? '', t)) : [];

  return (
    <PosterDetail
      thumb={p?.thumb}
      actions={p ? (
        <>
          <IconButton glass={false} name={saved ? 'heart.fill' : 'heart'} color={saved ? C.rose : C.text} label={saved ? tr('Saved to library') : tr('Save to library')} onPress={() => setSaved(toggleSavedSynced({ id, kind: 'playlist', title: p.title, subtitle: p.subtitle, thumb: p.thumb ?? '' }))} />
          <IconButton glass={false} name="magnifyingglass" label={tr('Find in playlist')} onPress={() => setQ(q == null ? '' : null)} />
          <IconButton glass={false} name="ellipsis" label={tr('More: copy, download, share')} onPress={more} />
        </>
      ) : null}>
      {err ? <ErrorView error={err} retry={load} /> : !p ? <Loading /> : (
        <View>
          <PosterTitle title={p.title} subtitle={p.subtitle?.split(' • ')[0] || 'YouTube Music'} meta={p.subtitle?.split(' • ').slice(1).join(' • ') || tr('Playlist')} />
          <PosterPlayRow disabled={!p.tracks.length} onPlay={() => playQueue(p.tracks, 0, p.title)} onShuffle={() => playQueue(p.tracks, 0, p.title, { shuffle: true })} onDownload={() => downloadAll(p.tracks)} />
          {q != null ? <TrackFilter value={q} onChange={setQ} /> : null}
          <Description text={p.description} />
          <RNText style={{ color: C.text, fontSize: 14, fontWeight: '700', paddingHorizontal: 16, marginTop: 16 }}>{tr('{count} tracks', { count: `${p.tracks.length}${p.more ? '+' : ''}` })}</RNText>
          <View style={{ marginTop: 6 }}>
            <Progressive items={shown} render={(t, i) => <SongRow key={t.id + i} track={t} onPress={() => playQueue(shown, i, p.title)} onMore={() => openActions(t)} />} />
          </View>
          {p.more && q == null ? <View style={{ padding: 16 }}><Button kind="glass" label={loadingMore ? tr('Loading…') : tr('Load more')} onPress={more2} /></View> : null}
        </View>
      )}
    </PosterDetail>
  );
}

function LocalPlaylistView({ id }: { id: string }) {
  const [tick, setTick] = useState(0);
  const [q, setQ] = useState<string | null>(null);
  const meta = getPlaylist(id);
  const tracks = playlistSongs(id);
  void tick;
  if (!meta) return <DetailScreen><Empty title={tr('Playlist not found')} /></DetailScreen>;

  const rename = () =>
    Alert.prompt?.(tr('Rename playlist'), undefined, (name) => { if (name?.trim()) { renamePlaylistSynced(id, name.trim()); setTick((t) => t + 1); } }, 'plain-text', meta.name);
  const remove = () =>
    Alert.alert(
      tr('Delete playlist?'),
      meta.ytId ? tr('“{name}” is synced with your YouTube account. Deleting it on YouTube can’t be undone.', { name: meta.name }) : tr('“{name}” will be removed from this phone. Songs stay in your library.', { name: meta.name }),
      meta.ytId
        ? [
            { text: tr('Cancel'), style: 'cancel' },
            { text: tr('Remove from phone'), onPress: () => { deletePlaylistSynced(id, false); router.back(); } },
            { text: tr('Delete on YouTube too'), style: 'destructive', onPress: () => { deletePlaylistSynced(id, true); router.back(); } },
          ]
        : [
            { text: tr('Cancel'), style: 'cancel' },
            { text: tr('Delete'), style: 'destructive', onPress: () => { deletePlaylistSynced(id, false); router.back(); } },
          ],
    );

  const shown = tracks.filter((t) => matches(q ?? '', t));
  return (
    <PosterDetail
      thumb={meta.thumb}
      actions={
        <>
          <IconButton glass={false} name="magnifyingglass" label={tr('Find in playlist')} onPress={() => setQ(q == null ? '' : null)} />
          <IconButton glass={false} name="pencil" label={tr('Rename')} onPress={rename} />
          <IconButton glass={false} name="trash" label={tr('Delete playlist')} onPress={remove} />
        </>
      }>
      <PosterTitle title={meta.name} subtitle={meta.ytId ? 'YouTube Music' : tr('Your playlist')} meta={meta.ytId ? tr('Synced playlist') : tr('On this phone')} />
      <PosterPlayRow disabled={!tracks.length} onPlay={() => playQueue(tracks, 0, meta.name)} onShuffle={() => playQueue(tracks, 0, meta.name, { shuffle: true })} onDownload={() => downloadAll(tracks)} />
      {q != null ? <TrackFilter value={q} onChange={setQ} /> : null}
      <Description text={meta.description} />
      <RNText style={{ color: C.text, fontSize: 14, fontWeight: '700', paddingHorizontal: 16, marginTop: 16 }}>{tr('{length} tracks', { length: tracks.length })}</RNText>
      {!tracks.length ? <Empty title={tr('No songs yet')} body={tr('Use ··· › Add to playlist on any song.')} /> : null}
      <View style={{ marginTop: 6 }}>
        <Progressive items={shown} render={(t, i) => (
          <SongRow
            key={t.id}
            track={t}
            onPress={() => playQueue(shown, i, meta.name)}
            onMore={() => openActions(t)}
            right={<IconButton glass={false} name="minus.circle" size={18} label={tr('Remove from playlist')} onPress={() => { removeFromPlaylistSynced(id, t.id); setTick((x) => x + 1); }} />}
          />
        )} />
      </View>
    </PosterDetail>
  );
}
