import { create } from 'zustand';

import {
  addToPlaylist,
  createPlaylist,
  deletePlaylist,
  getPlaylist,
  isSaved,
  kvGet,
  kvSet,
  likedIds,
  localPlaylists,
  playlistSongs,
  unlikeId,
  playlistByYtId,
  removeFromPlaylist,
  renamePlaylist,
  replacePlaylistSongs,
  savedItems,
  setLikedAt,
  setPlaylistYtId,
  setSavedItem,
  updatePlaylistMeta,
} from './db';
import type { Item, Track } from './types';
import {
  albumPlaylistId,
  isSignedIn,
  libraryAll,
  playlistAll,
  rateSong,
  ytAddToPlaylist,
  ytCreatePlaylist,
  ytDeletePlaylist,
  ytHistory,
  ytRemoveFromPlaylist,
  ytRenamePlaylist,
  ytSavePlaylist,
  ytSubscribe,
} from './yt/client';

/**
 * Two-way sync with the signed-in YouTube Music library:
 * YouTube → phone: liked songs (LM), your playlists and their songs, saved albums, subscribed
 * artists, watch history. Phone → YouTube: likes, saves, subscriptions and playlist edits as they
 * happen, plus anything changed on the phone while signed out (pushed on the next sync).
 *
 * Deletions are told apart from local additions with snapshots of what YouTube had last time:
 * gone from YouTube since the last sync → removed here; never on YouTube → pushed there.
 */

export interface SyncState {
  running: boolean;
  step?: string;
  last?: number;
  error?: string;
  counts?: { liked: number; playlists: number; albums: number; artists: number; history: number };
}

export const useSync = create<SyncState>(() => ({ running: false, last: kvGet<number>('sync.last', 0) || undefined, counts: kvGet('sync.counts', undefined) }));

const snap = (k: string) => new Set(kvGet<string[]>(`sync.snap.${k}`, []));
const saveSnap = (k: string, ids: Iterable<string>) => kvSet(`sync.snap.${k}`, [...ids]);
const warn = (what: string) => (e: unknown) => console.warn(`[sync] ${what}:`, e instanceof Error ? e.message : e);

let running: Promise<void> | null = null;

/** Runs a full sync; a second call while one runs waits for it. */
export function syncLibrary(): Promise<void> {
  if (!isSignedIn()) return Promise.resolve();
  if (!running) running = run().finally(() => (running = null));
  return running;
}

/** Syncs when the last one is older than `maxAgeMin`. */
export function syncIfStale(maxAgeMin = 20) {
  const last = useSync.getState().last ?? 0;
  if (isSignedIn() && Date.now() - last > maxAgeMin * 60_000) syncLibrary().catch(() => {});
}

async function run() {
  const set = (p: Partial<SyncState>) => useSync.setState(p);
  set({ running: true, error: undefined });
  const counts = { liked: 0, playlists: 0, albums: 0, artists: 0, history: 0 };
  const errors: string[] = [];
  const step = async (name: string, fn: () => Promise<void>) => {
    set({ step: name });
    try {
      await fn();
    } catch (e) {
      errors.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
      warn(name)(e);
    }
  };

  await step('Liked songs', async () => {
    const yt = (await playlistAll('LM')).tracks;
    const prev = snap('liked');
    const ytIds = new Set(yt.map((t) => t.id));
    const local = new Set(likedIds());
    const base = Date.now();
    yt.forEach((t, i) => setLikedAt(t, base - i)); // keep YouTube's order
    for (const id of local) {
      if (ytIds.has(id)) continue;
      if (prev.has(id)) unlikeId(id); // unliked on YouTube
      else {
        await rateSong(id, true).catch(warn('push like')); // liked on the phone while offline
        ytIds.add(id);
      }
    }
    saveSnap('liked', ytIds);
    counts.liked = ytIds.size;
  });

  await step('Playlists', async () => {
    const items = (await libraryAll('FEmusic_liked_playlists')).filter((i) => i.kind === 'playlist' && i.id !== 'LM' && i.id !== 'SE' && !i.id.startsWith('RDCLAK'));
    const prev = snap('playlists');
    const now = new Set<string>();
    for (const it of items.slice(0, 60)) {
      now.add(it.id);
      try {
        const full = await playlistAll(it.id, 1000);
        let local = playlistByYtId(it.id);
        if (!local) {
          const id = createPlaylist(full.title || it.title, full.description, it.id);
          local = getPlaylist(id);
        }
        if (local) {
          updatePlaylistMeta(local.id, full.title || it.title, full.description, it.thumb || full.thumb);
          replacePlaylistSongs(local.id, full.tracks);
        }
      } catch (e) {
        warn(`playlist ${it.title}`)(e);
      }
    }
    // Deleted on YouTube since the last sync → delete the mirror here.
    for (const p of localPlaylists()) {
      if (p.ytId && prev.has(p.ytId) && !now.has(p.ytId)) deletePlaylist(p.id);
    }
    // Made on the phone while signed out → create on YouTube.
    for (const p of localPlaylists()) {
      if (p.ytId) continue;
      const songs = playlistSongs(p.id).map((t) => t.id);
      const ytId = await ytCreatePlaylist(p.name, songs, p.description).catch(warn('push playlist'));
      if (ytId) {
        setPlaylistYtId(p.id, ytId);
        now.add(ytId);
      }
    }
    saveSnap('playlists', now);
    counts.playlists = now.size;
  });

  const mirror = async (kind: 'album' | 'artist', browseId: string, push: (i: Item) => Promise<unknown>) => {
    const yt = (await libraryAll(browseId)).filter((i) => i.kind === kind);
    const prev = snap(kind);
    const ytIds = new Set(yt.map((i) => i.id));
    const base = Date.now();
    yt.forEach((i, n) => setSavedItem({ ...i, kind }, true, base - n));
    for (const i of savedItems(kind)) {
      if (ytIds.has(i.id)) continue;
      if (prev.has(i.id)) setSavedItem(i, false); // removed on YouTube
      else {
        await push(i).catch(warn(`push ${kind}`));
        ytIds.add(i.id);
      }
    }
    saveSnap(kind, ytIds);
    return ytIds.size;
  };

  await step('Albums', async () => {
    counts.albums = await mirror('album', 'FEmusic_liked_albums', async (i) => {
      const pid = await albumPlaylistId(i.id);
      if (pid) await ytSavePlaylist(pid, true);
    });
  });

  await step('Artists', async () => {
    counts.artists = await mirror('artist', 'FEmusic_library_corpus_artists', (i) => ytSubscribe(i.id, true));
  });

  await step('History', async () => {
    const days = await ytHistory();
    kvSet('yt.history', days);
    counts.history = days.reduce((n, d) => n + d.tracks.length, 0);
  });

  const last = Date.now();
  kvSet('sync.last', last);
  kvSet('sync.counts', counts);
  set({ running: false, step: undefined, last, counts, error: errors.length ? errors.join('\n') : undefined });
}

export const ytHistoryCache = () => kvGet<{ day: string; tracks: Track[] }[]>('yt.history', []);

// ── changes made on the phone, sent to YouTube as they happen ──────────────

const updateSnap = (k: string, id: string, on: boolean) => {
  const s = snap(k);
  if (on) s.add(id);
  else s.delete(id);
  saveSnap(k, s);
};

/** Like or unlike a song here and on YouTube. */
export function likeSong(t: Track, like: boolean) {
  setLikedAt(t, like ? Date.now() : null);
  if (!isSignedIn()) return;
  rateSong(t.id, like).then(() => updateSnap('liked', t.id, like)).catch(warn('like'));
}

/** Toggle an album, artist, playlist or podcast in the library here and on YouTube. Returns the new state. */
export function toggleSavedSynced(i: Pick<Item, 'id' | 'kind' | 'title' | 'subtitle' | 'thumb'>): boolean {
  const on = !isSaved(i.id);
  setSavedItem(i, on);
  if (!isSignedIn()) return on;
  const push =
    i.kind === 'artist' ? ytSubscribe(i.id, on)
    : i.kind === 'album' ? albumPlaylistId(i.id).then((pid) => (pid ? ytSavePlaylist(pid, on) : undefined))
    : i.kind === 'playlist' || i.kind === 'podcast' ? ytSavePlaylist(i.id, on)
    : Promise.resolve();
  push.then(() => (i.kind === 'artist' || i.kind === 'album') && updateSnap(i.kind, i.id, on)).catch(warn(`save ${i.kind}`));
  return on;
}

/** Creates a playlist here and, when signed in, on YouTube (private). */
export function createPlaylistSynced(name: string, description?: string, tracks: Track[] = []): string {
  const id = createPlaylist(name, description);
  if (tracks.length) addToPlaylist(id, tracks);
  if (isSignedIn()) {
    ytCreatePlaylist(name, tracks.map((t) => t.id), description)
      .then((ytId) => {
        if (!ytId) return;
        setPlaylistYtId(id, ytId);
        updateSnap('playlists', ytId, true);
      })
      .catch(warn('create playlist'));
  }
  return id;
}

export function addToPlaylistSynced(playlistId: string, tracks: Track[]) {
  addToPlaylist(playlistId, tracks);
  const yt = getPlaylist(playlistId)?.ytId;
  if (yt && isSignedIn()) ytAddToPlaylist(yt, tracks.map((t) => t.id)).catch(warn('add to playlist'));
}

export function removeFromPlaylistSynced(playlistId: string, songId: string) {
  removeFromPlaylist(playlistId, songId);
  const yt = getPlaylist(playlistId)?.ytId;
  if (yt && isSignedIn()) ytRemoveFromPlaylist(yt, [songId]).catch(warn('remove from playlist'));
}

export function renamePlaylistSynced(playlistId: string, name: string) {
  renamePlaylist(playlistId, name);
  const yt = getPlaylist(playlistId)?.ytId;
  if (yt && isSignedIn()) ytRenamePlaylist(yt, name).catch(warn('rename playlist'));
}

/** Deletes the playlist here; with `onYouTube`, also deletes it from the YouTube account. */
export function deletePlaylistSynced(playlistId: string, onYouTube: boolean) {
  const yt = getPlaylist(playlistId)?.ytId;
  deletePlaylist(playlistId);
  if (!yt) return;
  // Removed only from this phone, a YouTube playlist comes back on the next sync.
  if (onYouTube && isSignedIn()) ytDeletePlaylist(yt).then(() => updateSnap('playlists', yt, false)).catch(warn('delete playlist'));
}
