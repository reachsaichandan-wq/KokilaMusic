import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Share } from 'react-native';

import { getSong, isLiked } from '@/lib/db';
import { likeSong } from '@/lib/sync';
import { download, removeDownload, useDownloads } from '@/lib/downloads';
import { useLoad, useNow } from '@/lib/hooks';
import { activeLine, getLyrics, type Lyrics } from '@/lib/lyrics';
import { setRepeat, usePlayer } from '@/lib/player';
import { votes } from '@/lib/services';
import { useSettings } from '@/lib/settings';
import { artistNames, type Track } from '@/lib/types';

import { tr } from '@/lib/i18n';
export const compact = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(n));

/** Everything the Now Playing layouts share; each style only lays it out. */
export function usePlayerModel() {
  const p = usePlayer();
  const cur = p.current;
  const showDislikes = useSettings((s) => s.dislikes);
  const offset = useSettings((s) => s.lyricsOffsetMs);
  const dl = useDownloads((s) => (cur ? s.active[cur.id] : undefined));
  // Re-read after any download finishes or is removed (the store's version moves).
  useDownloads((s) => s.version);
  const downloaded = !!cur && dl == null && getSong(cur.id)?.downloadState === 'done';
  const now = useNow(20_000);
  const [likeFlip, setLikeFlip] = useState<{ id: string; v: boolean } | null>(null);
  const liked = cur ? (likeFlip?.id === cur.id ? likeFlip.v : isLiked(cur.id)) : false;
  const { data: rating } = useLoad(() => (cur && showDislikes ? votes(cur.id) : Promise.resolve(null)), [cur?.id, showDislikes]);
  const { data: lyrics } = useLoad<Lyrics | null>(() => (cur ? getLyrics(cur) : Promise.resolve(null)), [cur?.id]);

  const li = lyrics?.synced ? activeLine(lyrics.lines, p.position, offset) : -1;
  const lyricPreview = lyrics ? (lyrics.synced ? lyrics.lines.slice(Math.max(0, li), Math.max(0, li) + 3) : lyrics.lines.slice(0, 3)) : [];
  const duration = p.duration || cur?.duration || 0;
  const upNext = (() => {
    const i = p.order[p.cursor + 1];
    return i == null ? undefined : p.queue[i];
  })();

  const like = () => {
    if (!cur) return;
    const v = !liked;
    likeSong(cur, v);
    setLikeFlip({ id: cur.id, v });
  };
  const openArtist = (t: Track) => {
    const a = t.artists.find((x) => x.id);
    if (!a?.id) return;
    if (router.canGoBack()) router.back();
    router.push({ pathname: '/artist/[id]', params: { id: a.id } });
  };
  const share = (t: Track) => Share.share({ message: `${t.title} – ${artistNames(t.artists)} https://music.youtube.com/watch?v=${t.id}` });
  const cycleRepeat = () => setRepeat(p.repeat === 'off' ? 'all' : p.repeat === 'all' ? 'one' : 'off');
  const sleepLabel = p.sleepAt ? `${Math.max(1, Math.round((p.sleepAt - now) / 60000))}m` : 'Sleep';
  const save = () => {
    if (!cur) return;
    if (!downloaded) return void download(cur);
    Alert.alert(tr('Downloaded'), tr('“{title}” plays offline.', { title: cur.title }), [
      { text: tr('Keep'), style: 'cancel' },
      { text: tr('Remove download'), style: 'destructive', onPress: () => removeDownload(cur.id) },
    ]);
  };

  return { p, cur, liked, like, rating, lyrics, lyricPreview, duration, upNext, dl, downloaded, openArtist, share, cycleRepeat, sleepLabel, save };
}

export type PlayerModel = ReturnType<typeof usePlayerModel>;

/** Deterministic decorative bar heights for the waveform scrubber (not real audio analysis). */
export function waveBars(seed: string, n = 64) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  const k = (Math.abs(h) % 97) / 97;
  return Array.from({ length: n }, (_, i) => 8 + Math.round(Math.abs(Math.sin(i * (0.45 + k * 0.2)) * 22 + Math.sin(i * (1.5 + k)) * 10)));
}
