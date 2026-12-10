import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Share, View } from 'react-native';
import { Text } from '@/components/text';

import { Description, matches, PosterDetail, PosterPlayRow, PosterTitle, TrackFilter } from '@/components/detail';
import { openActions, ShelfView } from '@/components/media';
import { C } from '@/constants/theme';
import { ErrorView, IconButton, Loading, SongRow } from '@/components/ui';
import { isSaved } from '@/lib/db';
import { toggleSavedSynced } from '@/lib/sync';
import { useLoad } from '@/lib/hooks';
import { downloadAll } from '@/lib/downloads';
import { playQueue } from '@/lib/player';
import { fmtTime, type Page } from '@/lib/types';
import { album } from '@/lib/yt/client';

import { tr } from '@/lib/i18n';
export default function AlbumScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: p, error: err, reload: load } = useLoad<Page>(() => album(id), [id]);
  const [saved, setSaved] = useState(isSaved(id));

  const total = p?.tracks.reduce((s, t) => s + (t.duration ?? 0), 0) ?? 0;

  const [q, setQ] = useState<string | null>(null);
  const shown = p ? p.tracks.filter((t) => matches(q ?? '', t)) : [];
  const more = () =>
    p &&
    Alert.alert(p.title, undefined, [
      { text: tr('Download all'), onPress: () => downloadAll(p.tracks) },
      { text: tr('Share'), onPress: () => Share.share({ message: `${p.title} · ${p.subtitle ?? ''} https://music.youtube.com/browse/${id}` }) },
      { text: tr('Cancel'), style: 'cancel' },
    ]);

  return (
    <PosterDetail
      thumb={p?.thumb}
      actions={p ? (
        <>
          <IconButton glass={false} name={saved ? 'heart.fill' : 'heart'} color={saved ? C.rose : C.text} label={saved ? tr('In library') : tr('Add to library')} onPress={() => setSaved(toggleSavedSynced({ id, kind: 'album', title: p.title, subtitle: p.subtitle, thumb: p.thumb ?? '' }))} />
          <IconButton glass={false} name="magnifyingglass" label={tr('Find in album')} onPress={() => setQ(q == null ? '' : null)} />
          <IconButton glass={false} name="ellipsis" label={tr('More: download, share')} onPress={more} />
        </>
      ) : null}>
      {err ? <ErrorView error={err} retry={load} /> : !p ? <Loading /> : (
        <View>
          <PosterTitle title={p.title} subtitle={p.subtitle?.split(' • ').find((x) => !/^(Album|Single|EP|\d{4})$/.test(x)) ?? p.subtitle} meta={`${p.subtitle?.split(' • ').filter((x) => /^(Album|Single|EP|\d{4})$/.test(x)).join(' • ') || 'Album'} · ${fmtTime(total)}`} />
          <PosterPlayRow disabled={!p.tracks.length} onPlay={() => playQueue(p.tracks, 0, p.title)} onShuffle={() => playQueue(p.tracks, 0, p.title, { shuffle: true })} onDownload={() => downloadAll(p.tracks)} />
          {q != null ? <TrackFilter value={q} onChange={setQ} /> : null}
          <Description text={p.description} />
          <Text style={{ color: C.text, fontSize: 14, fontWeight: '700', paddingHorizontal: 16, marginTop: 16 }}>{tr('{length} tracks', { length: p.tracks.length })}</Text>
          <View style={{ marginTop: 6 }}>
            {shown.map((t) => {
              const n = p.tracks.indexOf(t);
              return <SongRow key={t.id + n} index={n + 1} track={t} onPress={() => playQueue(p.tracks, n, p.title)} onMore={() => openActions(t)} />;
            })}
          </View>
          {p.shelves.map((sh, i) => <ShelfView key={sh.title + i} shelf={sh} />)}
        </View>
      )}
    </PosterDetail>
  );
}
