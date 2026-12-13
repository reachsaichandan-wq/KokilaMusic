import { Platform } from 'react-native';
import * as Network from 'expo-network';
import { Directory, File, Paths } from 'expo-file-system';

import { getSong, kvGet, kvSet } from './db';
import { isCasting, onPreloaded, usePlayer, type Repeat } from './player';
import { settings } from './settings';
import type { Track } from './types';
import { useVideo } from './video';
import { resolveStream } from './yt/client';

// Spotify-style preloading: while a song plays, the next songs of the queue are saved to a cache, one
// at a time, so they start instantly and keep playing when the network is weak or gone. Separate from
// Downloads (nothing shows in the Library); cache files are evicted oldest-first.

/** How many upcoming songs to keep ready. */
export const PRELOAD_COUNT = 10;
/** The cache's size limit, and the free space it always leaves on the phone. */
const MAX_BYTES = 500 * 1e6;
const MIN_FREE = 500 * 1e6;
/** Wait between songs, so a burst of lookups doesn't look like a bot to YouTube. */
const GAP_MS = 4000;
/** A download that makes no progress this long is dropped (and retried later). */
const STALL_MS = 30_000;
/** After YouTube walls the lookups, rest this long. */
const BACKOFF_MS = 30 * 60_000;

interface Entry {
  /** File name in the preload folder (not a full path: the app's folder can move on iOS). */
  file: string;
  size: number;
  lastUsed: number;
  loudnessDb?: number;
}
type Index = Record<string, Entry>;

const KEY = 'preload.index';
let index: Index = {};
const save = () => kvSet(KEY, index);

const dir = () => {
  const d = new Directory(Paths.cache, 'preload');
  if (!d.exists) d.create({ intermediates: true });
  return d;
};

// ── Which songs ──────────────────────────────────────────────────────────────

/**
 * Ids of the next `n` songs in play order after `cursor`, each once. Repeat all wraps around to the
 * start; repeat one preloads nothing (the same song plays again).
 */
export function upcomingIds(s: { queue: { id: string }[]; order: number[]; cursor: number; repeat: Repeat }, n = PRELOAD_COUNT): string[] {
  if (s.repeat === 'one' || !s.order.length) return [];
  const cur = s.queue[s.order[s.cursor]]?.id;
  const out: string[] = [];
  const seen = new Set<string>(cur ? [cur] : []);
  const len = s.order.length;
  const steps = s.repeat === 'all' ? len - 1 : len - 1 - s.cursor;
  for (let k = 1; k <= steps && out.length < n; k++) {
    const id = s.queue[s.order[(s.cursor + k) % len]]?.id;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

// ── Lookups for the player ────────────────────────────────────────────────────

/** The cached file of a song, if it is complete and still on disk. */
export function preloadedFile(id: string): { uri: string; loudnessDb?: number } | null {
  const e = index[id];
  if (!e) return null;
  try {
    const f = new File(dir(), e.file);
    if (!f.exists) {
      delete index[id];
      save();
      return null;
    }
    return { uri: f.uri, loudnessDb: e.loudnessDb };
  } catch {
    return null;
  }
}

/** The song is playing from its cached file: keep that file longest. */
export function touchPreload(id: string) {
  const e = index[id];
  if (!e) return;
  e.lastUsed = Date.now();
  save();
}

/** A cached file that didn't play: forget it, so the song streams instead. */
export function dropPreload(id: string) {
  const e = index[id];
  if (!e) return;
  try {
    const f = new File(dir(), e.file);
    if (f.exists) f.delete();
  } catch {}
  delete index[id];
  save();
}

/** Downloaded by the user or preloaded: plays without the network. */
function isLocal(id: string): boolean {
  const song = getSong(id);
  return !!(song?.downloadState === 'done' && song.filePath) || !!preloadedFile(id);
}

let online = true;
/** The phone reports no internet. (Unknown counts as online.) */
export const isOffline = () => !online;

// ── The worker ────────────────────────────────────────────────────────────────

let started = false;
let want: string[] = [];
let running: { id: string; task: { cancel(): void } } | null = null;
/** Why the running download was stopped: not the song's fault, so it isn't counted as a failure. */
let stopReason: string | null = null;
/** Lookups failed for this many songs in a row (YouTube is likely refusing them all). */
let failStreak = 0;

/** Stops the running download without counting it against the song; it starts again later. */
function stopRunning(reason: string) {
  if (!running) return;
  stopReason = reason;
  try {
    running.task.cancel();
  } catch {}
}

class Stopped extends Error {}

const withTimeout = <T,>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error('Timed out finding a stream')), ms))]);
let working = false;
let pausedUntil = 0;
const failures = new Map<string, { n: number; at: number }>();
let timer: ReturnType<typeof setTimeout> | null = null;

function allowed(): boolean {
  const st = settings();
  if (!st.preloadSongs || !online || Date.now() < pausedUntil) return false;
  if (isCasting() || useVideo.getState().id) return false;
  const p = usePlayer.getState();
  // The song that's playing comes first: wait until it actually plays.
  if (!p.current || p.buffering || (!p.playing && p.position < 1)) return false;
  return true;
}

let cellular = false;
function networkOk() {
  return !cellular || settings().preloadOnCellular;
}

function evict(keep: Set<string>) {
  let total = Object.values(index).reduce((a, e) => a + e.size, 0);
  const old = Object.entries(index)
    .filter(([id]) => !keep.has(id))
    .sort((a, b) => a[1].lastUsed - b[1].lastUsed);
  for (const [id] of old) {
    if (total <= MAX_BYTES) break;
    total -= index[id].size;
    dropPreload(id);
  }
}

/** Next song worth fetching now, or null. */
function nextTarget(): string | null {
  for (const id of want) {
    if (index[id]) continue;
    const song = getSong(id);
    if (song?.downloadState === 'done' && song.filePath) continue;
    const f = failures.get(id);
    // Two tries, then leave it until the queue changes; a growing wait between tries.
    if (f && (f.n >= 2 || Date.now() - f.at < f.n * 60_000)) continue;
    return id;
  }
  return null;
}

async function fetchOne(t: Track): Promise<void> {
  const s = await withTimeout(resolveStream(t.id, settings().quality, false, { file: true }), 30_000);
  const ext = s.mime.includes('webm') ? 'webm' : 'm4a';
  const part = new File(dir(), `${t.id}.part`);
  if (part.exists) part.delete();
  let last = Date.now();
  let bytes = 0;
  const task = File.createDownloadTask(s.url, part, {
    onProgress: ({ bytesWritten }: { bytesWritten: number }) => {
      if (bytesWritten > bytes) {
        bytes = bytesWritten;
        last = Date.now();
      }
    },
  } as never);
  running = { id: t.id, task };
  stopReason = null;
  let stalled = false;
  const stall = setInterval(() => {
    if (Date.now() - last > STALL_MS) {
      stalled = true;
      try {
        task.cancel();
      } catch {}
    }
  }, 5000);
  let result: File | null = null;
  let error: unknown;
  try {
    result = await task.downloadAsync();
  } catch (e) {
    error = e;
  } finally {
    clearInterval(stall);
    running = null;
  }
  const done = new File(dir(), `${t.id}.part`);
  const drop = () => {
    try {
      if (done.exists) done.delete();
    } catch {}
  };
  if (stopReason && !stalled) {
    drop();
    throw new Stopped(stopReason);
  }
  if (error || !result) {
    drop();
    throw stalled ? new Error('download stalled') : error instanceof Error ? error : new Error('download did not finish');
  }
  const size = done.exists ? (done.size ?? 0) : 0;
  // A file cut off partway (some YouTube clients refuse the rest) would stop mid-song: don't keep it.
  if (!size || (s.contentLength && size < s.contentLength * 0.98)) {
    drop();
    throw new Error(`incomplete file (${size} of ${s.contentLength ?? '?'} bytes)`);
  }
  const name = `${t.id}.${ext}`;
  const old = new File(dir(), name);
  if (old.exists) old.delete();
  done.rename(name);
  index[t.id] = { file: name, size, lastUsed: Date.now(), loudnessDb: s.loudnessDb };
  save();
}

function freeSpaceOk(): boolean {
  try {
    return Paths.availableDiskSpace >= MIN_FREE;
  } catch {
    return true;
  }
}

async function work() {
  if (working) return;
  working = true;
  try {
    while (allowed() && networkOk()) {
      if (!freeSpaceOk()) break;
      const id = nextTarget();
      if (!id) break;
      const t = usePlayer.getState().queue.find((x) => x.id === id);
      if (!t) break;
      try {
        await fetchOne(t);
        failures.delete(id);
        failStreak = 0;
        evict(new Set([usePlayer.getState().current?.id ?? '', ...want]));
        onPreloaded(id);
      } catch (e) {
        if (e instanceof Stopped) break; // paused for the playing song, the network, or settings
        const msg = e instanceof Error ? e.message : String(e);
        const f = failures.get(id);
        failures.set(id, { n: (f?.n ?? 0) + 1, at: Date.now() });
        console.warn(`[preload] ${t.title} (${id}) failed:`, msg);
        // Several songs in a row, or YouTube's bot wall: rest, so preloading doesn't make it worse.
        if (++failStreak >= 3 || /bot|sign in to confirm|LOGIN_REQUIRED/i.test(msg)) {
          failStreak = 0;
          pausedUntil = Date.now() + BACKOFF_MS;
          console.warn('[preload] YouTube is refusing these songs; resting for 30 minutes');
          break;
        }
      }
      await new Promise((r) => setTimeout(r, GAP_MS));
    }
  } finally {
    working = false;
  }
}

/** Recomputes the songs to preload (debounced) and starts the worker. */
function schedule(delay = 1000) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    const p = usePlayer.getState();
    want = settings().preloadSongs ? upcomingIds(p) : [];
    // A download for a song that left the window is not worth finishing.
    if (running && !want.includes(running.id)) stopRunning('left the queue window');
    void work();
  }, delay);
}

/** Starts preloading (once, after the player is ready). */
export function startPreload() {
  if (started || Platform.OS === 'web') return;
  started = true;
  index = kvGet<Index>(KEY, {});
  // Entries from before names were stored: keep only the file name.
  for (const e of Object.values(index)) e.file = e.file.split('/').pop() ?? e.file;
  // Leftovers: half-written files, and files the index doesn't know.
  try {
    const known = new Set(Object.values(index).map((e) => e.file));
    for (const e of dir().list()) {
      if (e instanceof File && (e.name.endsWith('.part') || !known.has(e.name))) e.delete();
    }
  } catch {}
  for (const id of Object.keys(index)) preloadedFile(id);

  usePlayer.subscribe((s, prev) => {
    // The playing song needs the network: step aside until it plays (unless it is a file on the phone).
    if (s.buffering && !prev.buffering && running && s.current && !isLocal(s.current.id)) stopRunning('the playing song is loading');
    if (s.cursor !== prev.cursor || s.order !== prev.order || s.queue !== prev.queue || s.repeat !== prev.repeat) {
      failures.clear();
      schedule();
    } else if ((s.playing && !prev.playing) || (prev.buffering && !s.buffering)) {
      schedule(2000);
    }
  });
  useVideo.subscribe((s, prev) => {
    if (!s.id && prev.id) schedule(2000);
  });
  const onNet = (st: Network.NetworkState) => {
    const was = online;
    const wasCell = cellular;
    online = st.isInternetReachable !== false && st.isConnected !== false;
    cellular = st.type === Network.NetworkStateType.CELLULAR;
    if (!online || !networkOk()) stopRunning('network');
    else if (!was || wasCell !== cellular) schedule(3000);
  };
  Network.getNetworkStateAsync().then(onNet).catch(() => {});
  Network.addNetworkStateListener(onNet);
  schedule(5000);
}

/** Settings changed: start or stop. */
export function preloadSettingsChanged() {
  if (!settings().preloadSongs || !networkOk()) stopRunning('settings');
  schedule(500);
}

/** "Clear cache" in Settings: drop every preloaded song. */
export function clearPreload() {
  stopRunning('cleared');
  index = {};
  save();
  try {
    const d = new Directory(Paths.cache, 'preload');
    if (d.exists) d.delete();
  } catch {}
}

export function preloadSize(): number {
  return Object.values(index).reduce((a, e) => a + e.size, 0);
}
