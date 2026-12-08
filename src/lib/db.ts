import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';

import type { Item, Track } from './types';
import { tr } from './i18n';

/**
 * Everything the app remembers lives in this one on-device SQLite file. There is no account,
 * no server copy and no analytics upload: history, likes, playlists and Wrapped are local only.
 */
let db: SQLiteDatabase | null = null;

const SCHEMA = `
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS songs (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  artists TEXT NOT NULL DEFAULT '[]',
  album TEXT,
  duration REAL,
  thumb TEXT NOT NULL DEFAULT '',
  is_video INTEGER NOT NULL DEFAULT 0,
  liked_at INTEGER,
  added_at INTEGER NOT NULL,
  file_path TEXT,
  file_size INTEGER,
  download_state TEXT
);
CREATE TABLE IF NOT EXISTS play_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  song_id TEXT NOT NULL,
  played_at INTEGER NOT NULL,
  listened_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS play_events_song ON play_events(song_id);
CREATE INDEX IF NOT EXISTS play_events_at ON play_events(played_at);
CREATE TABLE IF NOT EXISTS playlists (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  thumb TEXT,
  yt_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS playlist_songs (
  playlist_id TEXT NOT NULL,
  song_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (playlist_id, song_id)
);
CREATE TABLE IF NOT EXISTS saved (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT,
  thumb TEXT,
  saved_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS search_history (
  query TEXT PRIMARY KEY NOT NULL,
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS lyrics_cache (
  song_id TEXT PRIMARY KEY NOT NULL,
  source TEXT NOT NULL,
  synced INTEGER NOT NULL,
  body TEXT NOT NULL,
  fetched_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS kv (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
);
`;

export function getDb(): SQLiteDatabase {
  if (!db) {
    db = openDatabaseSync('simp.db');
    db.execSync(SCHEMA);
  }
  return db;
}

// ── key/value ─────────────────────────────────────────────────────────────

export const kvGet = <T>(key: string, fallback: T): T => {
  const row = getDb().getFirstSync<{ value: string }>('SELECT value FROM kv WHERE key = ?', key);
  if (!row) return fallback;
  try { return JSON.parse(row.value) as T; } catch { return fallback; }
};
export const kvSet = (key: string, value: unknown) =>
  getDb().runSync('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));

// ── songs ─────────────────────────────────────────────────────────────────

interface SongRow {
  id: string; title: string; artists: string; album: string | null; duration: number | null; thumb: string;
  is_video: number; liked_at: number | null; added_at: number; file_path: string | null; file_size: number | null; download_state: string | null;
}

export interface SongRecord extends Track {
  likedAt?: number;
  addedAt: number;
  filePath?: string;
  fileSize?: number;
  downloadState?: 'queued' | 'downloading' | 'done' | 'failed';
}

const rowToSong = (r: SongRow): SongRecord => ({
  id: r.id,
  title: r.title,
  artists: JSON.parse(r.artists),
  album: r.album ? JSON.parse(r.album) : undefined,
  duration: r.duration ?? undefined,
  thumb: r.thumb,
  isVideo: !!r.is_video,
  likedAt: r.liked_at ?? undefined,
  addedAt: r.added_at,
  filePath: r.file_path ?? undefined,
  fileSize: r.file_size ?? undefined,
  downloadState: (r.download_state as SongRecord['downloadState']) ?? undefined,
});

export function upsertSong(t: Track) {
  getDb().runSync(
    `INSERT INTO songs (id, title, artists, album, duration, thumb, is_video, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET title = excluded.title, artists = excluded.artists,
       album = COALESCE(excluded.album, songs.album), duration = COALESCE(excluded.duration, songs.duration),
       thumb = CASE WHEN excluded.thumb != '' THEN excluded.thumb ELSE songs.thumb END`,
    t.id, t.title, JSON.stringify(t.artists ?? []), t.album ? JSON.stringify(t.album) : null, t.duration ?? null, t.thumb ?? '', t.isVideo ? 1 : 0, Date.now(),
  );
}

export const getSong = (id: string): SongRecord | null => {
  const r = getDb().getFirstSync<SongRow>('SELECT * FROM songs WHERE id = ?', id);
  return r ? rowToSong(r) : null;
};

export function setLiked(t: Track, liked: boolean) {
  upsertSong(t);
  getDb().runSync('UPDATE songs SET liked_at = ? WHERE id = ?', liked ? Date.now() : null, t.id);
}

/** Like with an explicit time, so synced likes keep YouTube's order. */
export function setLikedAt(t: Track, at: number | null) {
  upsertSong(t);
  getDb().runSync('UPDATE songs SET liked_at = ? WHERE id = ?', at, t.id);
}
export const unlikeId = (id: string) => getDb().runSync('UPDATE songs SET liked_at = NULL WHERE id = ?', id);
export const likedIds = (): string[] => getDb().getAllSync<{ id: string }>('SELECT id FROM songs WHERE liked_at IS NOT NULL').map((r) => r.id);

export const isLiked = (id: string) => !!getDb().getFirstSync<{ liked_at: number | null }>('SELECT liked_at FROM songs WHERE id = ? AND liked_at IS NOT NULL', id);

export const likedSongs = (): SongRecord[] =>
  getDb().getAllSync<SongRow>('SELECT * FROM songs WHERE liked_at IS NOT NULL ORDER BY liked_at DESC').map(rowToSong);

export const downloadedSongs = (): SongRecord[] =>
  getDb().getAllSync<SongRow>("SELECT * FROM songs WHERE download_state IS NOT NULL ORDER BY added_at DESC").map(rowToSong);

export function setDownload(id: string, state: SongRecord['downloadState'] | null, path?: string | null, size?: number | null) {
  getDb().runSync('UPDATE songs SET download_state = ?, file_path = ?, file_size = ? WHERE id = ?', state ?? null, path ?? null, size ?? null, id);
}

export const allSongs = (): SongRecord[] => getDb().getAllSync<SongRow>('SELECT * FROM songs ORDER BY added_at DESC').map(rowToSong);

// ── listening history (local tracking) ────────────────────────────────────

export function recordPlay(id: string, listenedMs: number) {
  getDb().runSync('INSERT INTO play_events (song_id, played_at, listened_ms) VALUES (?, ?, ?)', id, Date.now(), Math.round(listenedMs));
}

export const recentlyPlayed = (limit = 100): (SongRecord & { playedAt: number })[] =>
  getDb()
    .getAllSync<SongRow & { played_at: number }>(
      `SELECT s.*, MAX(e.played_at) AS played_at FROM play_events e JOIN songs s ON s.id = e.song_id
       GROUP BY e.song_id ORDER BY played_at DESC LIMIT ?`, limit)
    .map((r) => ({ ...rowToSong(r), playedAt: r.played_at }));

export const mostPlayed = (sinceMs = 0, limit = 50): (SongRecord & { plays: number; ms: number })[] =>
  getDb()
    .getAllSync<SongRow & { plays: number; ms: number }>(
      `SELECT s.*, COUNT(*) AS plays, SUM(e.listened_ms) AS ms FROM play_events e JOIN songs s ON s.id = e.song_id
       WHERE e.played_at >= ? GROUP BY e.song_id ORDER BY plays DESC, ms DESC LIMIT ?`, sinceMs, limit)
    .map((r) => ({ ...rowToSong(r), plays: r.plays, ms: r.ms }));

export const historyByDay = (limit = 300) =>
  getDb()
    .getAllSync<SongRow & { played_at: number }>(
      'SELECT s.*, e.played_at FROM play_events e JOIN songs s ON s.id = e.song_id ORDER BY e.played_at DESC LIMIT ?', limit)
    .map((r) => ({ ...rowToSong(r), playedAt: r.played_at }));

export const clearHistory = () => getDb().runSync('DELETE FROM play_events');

export interface Stats {
  totalMs: number;
  plays: number;
  days: number;
  topSongs: (SongRecord & { plays: number; ms: number })[];
  topArtists: { name: string; id?: string; ms: number; plays: number; thumb: string }[];
  topAlbums: { name: string; id?: string; plays: number; thumb: string; artist: string }[];
  byHour: number[];
  biggestDay?: { day: string; ms: number };
  newArtistShare: number;
}

export function stats(fromMs: number, toMs = Date.now()): Stats {
  const d = getDb();
  const rows = d.getAllSync<SongRow & { played_at: number; listened_ms: number }>(
    'SELECT s.*, e.played_at, e.listened_ms FROM play_events e JOIN songs s ON s.id = e.song_id WHERE e.played_at BETWEEN ? AND ?', fromMs, toMs);
  const byHour = new Array(24).fill(0);
  const days = new Map<string, number>();
  const artists = new Map<string, { name: string; id?: string; ms: number; plays: number; thumb: string; first: number }>();
  const albums = new Map<string, { name: string; id?: string; plays: number; thumb: string; artist: string }>();
  let totalMs = 0;
  for (const r of rows) {
    const s = rowToSong(r);
    totalMs += r.listened_ms;
    const dt = new Date(r.played_at);
    byHour[dt.getHours()] += r.listened_ms;
    const key = dt.toISOString().slice(0, 10);
    days.set(key, (days.get(key) ?? 0) + r.listened_ms);
    for (const a of s.artists.slice(0, 1)) {
      const k = a.id ?? a.name;
      const cur = artists.get(k) ?? { name: a.name, id: a.id, ms: 0, plays: 0, thumb: s.thumb, first: r.played_at };
      cur.ms += r.listened_ms; cur.plays += 1; cur.first = Math.min(cur.first, r.played_at);
      artists.set(k, cur);
    }
    if (s.album?.name) {
      const k = s.album.id ?? s.album.name;
      const cur = albums.get(k) ?? { name: s.album.name, id: s.album.id, plays: 0, thumb: s.thumb, artist: s.artists[0]?.name ?? '' };
      cur.plays += 1;
      albums.set(k, cur);
    }
  }
  const before = new Set(
    d.getAllSync<{ artists: string }>('SELECT s.artists FROM play_events e JOIN songs s ON s.id = e.song_id WHERE e.played_at < ?', fromMs)
      .map((r) => { const a = JSON.parse(r.artists)[0]; return a ? a.id ?? a.name : ''; }),
  );
  const artistList = [...artists.values()].sort((a, b) => b.ms - a.ms);
  const newArtists = artistList.filter((a) => !before.has(a.id ?? a.name)).length;
  const biggest = [...days.entries()].sort((a, b) => b[1] - a[1])[0];
  return {
    totalMs,
    plays: rows.length,
    days: days.size,
    topSongs: mostPlayed(fromMs, 5),
    topArtists: artistList.slice(0, 5),
    topAlbums: [...albums.values()].sort((a, b) => b.plays - a.plays).slice(0, 5),
    byHour,
    biggestDay: biggest ? { day: biggest[0], ms: biggest[1] } : undefined,
    newArtistShare: artistList.length ? newArtists / artistList.length : 0,
  };
}

// ── local playlists ───────────────────────────────────────────────────────

export interface LocalPlaylist { id: string; name: string; description?: string; thumb?: string; ytId?: string; createdAt: number; count: number }

export const localPlaylists = (): LocalPlaylist[] =>
  getDb().getAllSync<any>(
    `SELECT p.*, (SELECT COUNT(*) FROM playlist_songs ps WHERE ps.playlist_id = p.id) AS count,
       (SELECT s.thumb FROM playlist_songs ps JOIN songs s ON s.id = ps.song_id WHERE ps.playlist_id = p.id ORDER BY ps.position LIMIT 1) AS first_thumb
     FROM playlists p ORDER BY p.created_at DESC`)
    .map((r) => ({ id: r.id, name: r.name, description: r.description ?? undefined, thumb: r.thumb ?? r.first_thumb ?? undefined, ytId: r.yt_id ?? undefined, createdAt: r.created_at, count: r.count }));

export function createPlaylist(name: string, description?: string, ytId?: string): string {
  const id = `lp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  getDb().runSync('INSERT INTO playlists (id, name, description, yt_id, created_at) VALUES (?, ?, ?, ?, ?)', id, name, description ?? null, ytId ?? null, Date.now());
  return id;
}

export const renamePlaylist = (id: string, name: string) => getDb().runSync('UPDATE playlists SET name = ? WHERE id = ?', name, id);
export const deletePlaylist = (id: string) => {
  getDb().runSync('DELETE FROM playlist_songs WHERE playlist_id = ?', id);
  getDb().runSync('DELETE FROM playlists WHERE id = ?', id);
};

export function addToPlaylist(playlistId: string, tracks: Track[]) {
  const d = getDb();
  const max = d.getFirstSync<{ m: number | null }>('SELECT MAX(position) AS m FROM playlist_songs WHERE playlist_id = ?', playlistId)?.m ?? -1;
  tracks.forEach((t, i) => {
    upsertSong(t);
    d.runSync('INSERT OR IGNORE INTO playlist_songs (playlist_id, song_id, position, added_at) VALUES (?, ?, ?, ?)', playlistId, t.id, max + 1 + i, Date.now());
  });
}

export const removeFromPlaylist = (playlistId: string, songId: string) =>
  getDb().runSync('DELETE FROM playlist_songs WHERE playlist_id = ? AND song_id = ?', playlistId, songId);

export const playlistSongs = (playlistId: string): SongRecord[] =>
  getDb().getAllSync<SongRow>('SELECT s.* FROM playlist_songs ps JOIN songs s ON s.id = ps.song_id WHERE ps.playlist_id = ? ORDER BY ps.position', playlistId).map(rowToSong);

export const playlistByYtId = (ytId: string) => localPlaylists().find((p) => p.ytId === ytId) ?? null;
export const setPlaylistYtId = (id: string, ytId: string) => getDb().runSync('UPDATE playlists SET yt_id = ? WHERE id = ?', ytId, id);
export const updatePlaylistMeta = (id: string, name: string, description?: string, thumb?: string) =>
  getDb().runSync('UPDATE playlists SET name = ?, description = ?, thumb = ? WHERE id = ?', name, description ?? null, thumb ?? null, id);
/** Replaces a playlist's songs with YouTube's list, in YouTube's order. */
export function replacePlaylistSongs(id: string, tracks: Track[]) {
  const d = getDb();
  d.withTransactionSync(() => {
    d.runSync('DELETE FROM playlist_songs WHERE playlist_id = ?', id);
    tracks.forEach((t, i) => {
      upsertSong(t);
      d.runSync('INSERT OR IGNORE INTO playlist_songs (playlist_id, song_id, position, added_at) VALUES (?, ?, ?, ?)', id, t.id, i, Date.now());
    });
  });
}

export const getPlaylist = (id: string) => localPlaylists().find((p) => p.id === id) ?? null;

// ── saved albums / playlists / artists / podcasts ─────────────────────────

export const isSaved = (id: string) => !!getDb().getFirstSync('SELECT id FROM saved WHERE id = ?', id);
/** Returns true when the item is saved after the call. */
export function toggleSaved(i: Pick<Item, 'id' | 'kind' | 'title' | 'subtitle' | 'thumb'>): boolean {
  if (isSaved(i.id)) {
    getDb().runSync('DELETE FROM saved WHERE id = ?', i.id);
    return false;
  }
  getDb().runSync('INSERT INTO saved (id, kind, title, subtitle, thumb, saved_at) VALUES (?, ?, ?, ?, ?, ?)', i.id, i.kind, i.title, i.subtitle ?? null, i.thumb ?? null, Date.now());
  return true;
}
/** Sets saved state directly (sync). */
export function setSavedItem(i: Pick<Item, 'id' | 'kind' | 'title' | 'subtitle' | 'thumb'>, on: boolean, at = Date.now()) {
  if (!on) getDb().runSync('DELETE FROM saved WHERE id = ?', i.id);
  else getDb().runSync('INSERT INTO saved (id, kind, title, subtitle, thumb, saved_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET title = excluded.title, subtitle = excluded.subtitle, thumb = excluded.thumb', i.id, i.kind, i.title, i.subtitle ?? null, i.thumb ?? null, at);
}

export const savedItems = (kind?: string): Item[] =>
  getDb()
    .getAllSync<any>(kind ? 'SELECT * FROM saved WHERE kind = ? ORDER BY saved_at DESC' : 'SELECT * FROM saved ORDER BY saved_at DESC', ...(kind ? [kind] : []))
    .map((r) => ({ kind: r.kind, id: r.id, title: r.title, subtitle: r.subtitle ?? undefined, thumb: r.thumb ?? '', artists: [] }));

// ── search history ────────────────────────────────────────────────────────

export const addSearch = (q: string) => q.trim() && getDb().runSync('INSERT INTO search_history (query, at) VALUES (?, ?) ON CONFLICT(query) DO UPDATE SET at = excluded.at', q.trim(), Date.now());
export const searchHistory = (): string[] => getDb().getAllSync<{ query: string }>('SELECT query FROM search_history ORDER BY at DESC LIMIT 30').map((r) => r.query);
export const removeSearch = (q: string) => getDb().runSync('DELETE FROM search_history WHERE query = ?', q);
export const clearSearchHistory = () => getDb().runSync('DELETE FROM search_history');

// ── lyrics cache ──────────────────────────────────────────────────────────

export const cachedLyrics = (id: string) =>
  getDb().getFirstSync<{ source: string; synced: number; body: string }>('SELECT source, synced, body FROM lyrics_cache WHERE song_id = ?', id);
export const cacheLyrics = (id: string, source: string, synced: boolean, body: string) =>
  getDb().runSync('INSERT OR REPLACE INTO lyrics_cache (song_id, source, synced, body, fetched_at) VALUES (?, ?, ?, ?, ?)', id, source, synced ? 1 : 0, body, Date.now());
export const clearLyricsCache = () => getDb().runSync('DELETE FROM lyrics_cache');

// ── backup ────────────────────────────────────────────────────────────────

export function exportBackup(): string {
  const d = getDb();
  const dump: Record<string, unknown[]> = {};
  for (const t of ['songs', 'play_events', 'playlists', 'playlist_songs', 'saved', 'search_history', 'kv']) {
    dump[t] = d.getAllSync(`SELECT * FROM ${t}`);
  }
  return JSON.stringify({ app: 'simp-ios', version: 1, exportedAt: Date.now(), data: dump });
}

export function importBackup(json: string) {
  const parsed = JSON.parse(json);
  if (parsed?.app !== 'simp-ios') throw new Error(tr('Not a backup from this app'));
  const d = getDb();
  d.withTransactionSync(() => {
    for (const [table, rows] of Object.entries(parsed.data as Record<string, Record<string, unknown>[]>)) {
      if (!['songs', 'play_events', 'playlists', 'playlist_songs', 'saved', 'search_history', 'kv'].includes(table)) continue;
      for (const row of rows) {
        const cols = Object.keys(row).filter((c) => /^[a-z_]+$/.test(c));
        d.runSync(`INSERT OR REPLACE INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, ...cols.map((c) => row[c] as any));
      }
    }
  });
}
