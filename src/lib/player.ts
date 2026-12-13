import { createAudioPlaylist, setAudioModeAsync, type AudioPlaylist, type AudioPlaylistStatus, type AudioSource } from 'expo-audio';
import { File } from 'expo-file-system';
import { AppState, Platform } from 'react-native';
import { create } from 'zustand';

import { getSong, kvGet, kvSet, recordPlay, upsertSong } from './db';
import { lastfmNowPlaying, lastfmScrobble, sponsorSegments, type Segment } from './services';
import { isOwnBuild } from './env';
import { settings } from './settings';
import { artistNames, type Track } from './types';
import { dropPreload, isOffline, preloadedFile, touchPreload } from './preload';
import { peekStream, resolveStream, streamFailed, upNext, type Stream } from './yt/client';

export type Repeat = 'off' | 'all' | 'one';

interface PlayerState {
  queue: Track[];
  /** Order in which queue indexes are played (identity unless shuffled). */
  order: number[];
  /** Position inside `order`. */
  cursor: number;
  queueTitle: string;
  current?: Track;
  playing: boolean;
  buffering: boolean;
  position: number;
  duration: number;
  shuffle: boolean;
  repeat: Repeat;
  stream?: Stream;
  segments: Segment[];
  error?: string;
  sleepAt?: number;
  radioSeed?: string;
  volume: number;
  /** Name of the Chromecast the music is playing on, while casting. */
  castDevice?: string;
}

export const usePlayer = create<PlayerState>(() => ({
  queue: [],
  order: [],
  cursor: 0,
  queueTitle: '',
  playing: false,
  buffering: false,
  position: 0,
  duration: 0,
  shuffle: false,
  repeat: 'off',
  segments: [],
  volume: 1,
}));

const get = () => usePlayer.getState();
const set = (p: Partial<PlayerState>) => usePlayer.setState(p);

let pl: AudioPlaylist | null = null;
/** videoIds currently loaded in the native playlist window: [previous?, current, next?]. */
let slots: string[] = [];
let startedAt = 0;
let listenedMs = 0;
let lastTick = 0;
let scrobbled = false;
let sleepTimer: ReturnType<typeof setTimeout> | null = null;
let loadToken = 0;
/** True while a song picked by the user is being resolved; the native player still holds the old one. */
let loading = false;
/** Native events that arrive right after our own clear/add/remove describe our edit, not a real advance. */
let quietUntil = 0;
const quiet = () => { quietUntil = Date.now() + 1200; };

function ensure(): AudioPlaylist {
  if (pl) return pl;
  pl = createAudioPlaylist({ updateInterval: 500 });
  pl.addListener('playlistStatusUpdate', onStatus);
  pl.addListener('trackChanged', onTrackChanged);
  return pl;
}

// ── Chromecast ───────────────────────────────────────────────────────────────
// While a Cast session is up, the receiver plays the music and this phone only drives it: every
// control below goes to `castOut` instead of the native playlist. lib/cast.ts sets it.

/** A song the receiver can fetch itself: a plain, remote, non-HLS audio file. */
export interface CastMedia {
  url: string;
  mime: string;
}

export interface CastOutput {
  device: string;
  /** Replaces whatever the receiver plays with this song. */
  load(t: Track, media: CastMedia, at: number, play: boolean, rate: number): Promise<void>;
  /** Queues a song right after the current one on the receiver, unless it is already there. */
  queueNext(t: Track, media: CastMedia): Promise<void>;
  /** Queues a song right before the current one (Previous on the Cast notification). */
  queuePrevious(t: Track, media: CastMedia): Promise<void>;
  /** Asks the receiver for a fresh status. */
  refresh(): void;
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  setRate(rate: number): void;
  setVolume(v: number): void;
  stop(): void;
}

export interface CastStatus {
  /** Song id (customData) of the receiver's current item. */
  id?: string;
  state: 'playing' | 'paused' | 'buffering' | 'loading' | 'idle' | null;
  idle?: 'finished' | 'error' | 'cancelled' | 'interrupted' | null;
  position: number;
  duration?: number;
}

let castOut: CastOutput | null = null;
/** Id of the song the phone treats as playing on the receiver. */
let castLoadedId: string | null = null;
/** Id in the receiver's last status. */
let castLastId: string | null = null;
/** While a song is being loaded, statuses about any other song are stale. */
let castLoading = false;
/** YouTube client and format of each cast stream, for the log when the TV can't open one. */
const castDiag = new Map<string, string>();

export const isCasting = () => !!castOut;

/** Downloads (file://) and the HLS audio playlists can't be reached from a TV: always a plain stream. */
async function castMedia(t: Track): Promise<CastMedia> {
  const s = await resolveStream(t.id, settings().quality, false, { file: true });
  castDiag.set(t.id, `client ${/[?&]c=([^&]+)/.exec(s.url)?.[1] ?? '?'}, itag ${s.itag}, ${s.mime}`);
  return { url: s.url, mime: s.mime.split(';')[0].trim() || 'audio/mp4' };
}

/**
 * Puts the songs before and after the current one in the receiver's own queue: it then moves on by
 * itself (also with this phone asleep), and Next/Previous on the Cast notification work.
 */
async function castFill(out: CastOutput) {
  const token = loadToken;
  const cur = get().current;
  if (!cur) return;
  const ok = () => token === loadToken && castOut === out && get().current?.id === cur.id;
  const nc = nextCursor();
  const next = nc != null ? trackAt(nc) : undefined;
  try {
    if (next && next.id !== cur.id) {
      const media = await castMedia(next);
      if (ok()) await out.queueNext(next, media);
    }
    const s = get();
    const prev = s.cursor > 0 && s.repeat !== 'one' ? trackAt(s.cursor - 1) : undefined;
    if (prev && prev.id !== cur.id && ok()) {
      const media = await castMedia(prev);
      if (ok()) await out.queuePrevious(prev, media);
    }
  } catch (e) {
    console.warn('[cast] could not queue the next song:', e instanceof Error ? e.message : e);
  }
}

async function castCursor(cursor: number, autoplay: boolean, at = 0) {
  const out = castOut;
  const token = ++loadToken;
  const t = trackAt(cursor);
  if (!out || !t) return;
  set({ cursor, current: t, buffering: true, error: undefined });
  castLoading = true;
  castLoadedId = t.id;
  finishedId = null;
  try {
    const media = await castMedia(t);
    if (token !== loadToken || castOut !== out) return;
    await out.load(t, media, at, autoplay, settings().playbackSpeed);
    if (token !== loadToken) return;
    await beginTrack(t);
    set({ position: at, buffering: autoplay });
  } catch (e) {
    if (token !== loadToken) return;
    castLoadedId = null;
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(`[cast] could not play ${t.title} (${t.id}) on ${out.device}:`, msg, castDiag.get(t.id) ?? '');
    set({ buffering: false, error: `Couldn’t play on ${out.device}: ${msg}` });
    return;
  } finally {
    if (token === loadToken) castLoading = false;
  }
  // The receiver's status about the new song may have come while it was loading: ask again.
  out.refresh();
  void castFill(out);
}

/** The receiver moved to another song of its queue by itself (song ended, or the notification). */
function castMoved(id: string) {
  const s = get();
  const nc = nextCursor();
  let cursor = nc != null && trackAt(nc)?.id === id ? nc : -1;
  if (cursor < 0 && s.cursor > 0 && trackAt(s.cursor - 1)?.id === id) cursor = s.cursor - 1;
  if (cursor < 0) cursor = s.order.findIndex((qi) => s.queue[qi]?.id === id);
  if (cursor < 0) {
    // A song that has since left the queue: play what should come next instead.
    if (nc != null) void castCursor(nc, true);
    return;
  }
  finishListen();
  castLoadedId = id;
  finishedId = null;
  set({ cursor });
  const track = trackAt(cursor);
  if (track) void beginTrack(track);
  if (castOut) void castFill(castOut);
}

/**
 * A Cast session started: the receiver takes over. `resumedId` is the song a session that was
 * already running is playing (the app was reopened while the TV kept going): carry on with it.
 */
export function startCasting(out: CastOutput, resumed = false, resumedId?: string) {
  const s = get();
  const at = s.position;
  const wasPlaying = s.playing;
  castOut = out;
  castLoadedId = null;
  castLastId = null;
  castLoading = false;
  if (pl) {
    quiet();
    pl.pause();
    try {
      pl.setActiveForLockScreen(false);
    } catch {}
  }
  set({ castDevice: out.device, playing: false });
  if (resumedId) {
    const cursor = s.order.findIndex((qi) => s.queue[qi]?.id === resumedId);
    castLoadedId = castLastId = resumedId;
    if (cursor >= 0) {
      set({ cursor });
      const track = trackAt(cursor);
      if (track) void beginTrack(track);
    }
    out.refresh();
    void castFill(out);
    return;
  }
  if (s.current) void castCursor(s.cursor, resumed ? false : wasPlaying, at);
}

/** The Cast session ended: music comes back to this phone, paused where the receiver stopped. */
export function stopCasting() {
  if (!castOut) return;
  castOut = null;
  castLoadedId = castLastId = null;
  castLoading = false;
  loadToken++;
  const s = get();
  set({ castDevice: undefined, playing: false, buffering: false });
  if (s.current) void loadCursor(s.cursor, false, s.position);
}

/** Playback state reported by the receiver. */
export function onCastStatus(st: CastStatus) {
  if (!castOut) return;
  if (castLoading && st.id !== castLoadedId) return;
  // The receiver went on from the song we gave it to another one of its queue.
  if (!castLoading && st.id && castLoadedId && st.id !== castLoadedId && castLastId === castLoadedId) castMoved(st.id);
  if (st.id) castLastId = st.id;
  if (st.id && st.id !== castLoadedId) return;

  const now = Date.now();
  const playing = st.state === 'playing';
  if (playing && lastTick) listenedMs += now - lastTick;
  lastTick = playing ? now : 0;
  const s = get();
  set({
    playing,
    buffering: st.state === 'buffering' || st.state === 'loading',
    position: st.position,
    duration: st.duration && st.duration > 0 ? st.duration : s.duration,
  });
  if (s.current && !scrobbled && s.duration > 30 && (listenedMs > s.duration * 500 || listenedMs > 240_000)) {
    scrobbled = true;
    lastfmScrobble(s.current, startedAt);
  }
  if (st.state !== 'idle' || !castLoadedId || castLoadedId !== s.current?.id || finishedId === castLoadedId) return;
  if (st.idle === 'finished') {
    // The end of the receiver's queue (or repeat one): we pick what comes next.
    finishedId = castLoadedId;
    const nc = nextCursor();
    if (nc != null) void castCursor(nc, true);
    else finishListen();
  } else if (st.idle === 'error') {
    finishedId = castLoadedId;
    console.warn(`[cast] ${castOut.device} could not play ${s.current.title} (${s.current.id}):`, castDiag.get(s.current.id) ?? '');
    set({ buffering: false, error: `Couldn’t play on ${castOut.device}: the TV could not open this song.` });
  }
}

/** Position updates between statuses. */
export function onCastProgress(position: number, duration: number) {
  if (!castOut || castLoading || castLastId !== castLoadedId) return;
  const s = get();
  set({ position, duration: duration > 0 ? duration : s.duration });
  const seg = s.playing ? s.segments.find((g) => position >= g.start && position < g.end - 0.5) : undefined;
  if (seg) castOut.seek(seg.end);
}

const AUDIO_MODE = { playsInSilentMode: true, shouldPlayInBackground: isOwnBuild, interruptionMode: 'doNotMix' } as const;
/** True while a music video holds the Now Playing controls (yieldToVideo → reclaimNowPlaying). */
let videoOwnsNowPlaying = false;

/**
 * Take the iOS audio session back for music. expo-video re-evaluates the shared session whenever one
 * of its players changes (created, paused, closed, backgrounded) and, with no video playing, switches
 * it to "mix with others". iOS shows no Now Playing for a mixable session: no lock-screen player and
 * no Dynamic Island, although the music keeps playing. expo-audio's mode puts it back to a plain,
 * non-mixing playback session; then Now Playing is registered again.
 */
function claimAudioSession(relock = true) {
  setAudioModeAsync(AUDIO_MODE).catch(() => {});
  const t = get().current;
  if (relock && t && !videoOwnsNowPlaying) lockScreen(t);
}

/** Start music: own the session first so Now Playing (lock screen, Dynamic Island) can show. */
function playNow() {
  if (castOut) {
    castOut.play();
    return;
  }
  if (!pl) return;
  // Music starting means music owns Now Playing again, even if a video had it.
  const relock = videoOwnsNowPlaying;
  videoOwnsNowPlaying = false;
  claimAudioSession(relock);
  pl.play();
}

export async function initPlayer() {
  try {
    await setAudioModeAsync(AUDIO_MODE);
  } catch {}
  // Going to the background: expo-video pauses its idle players then, which re-runs its session
  // policy after us; claim the session again once that has settled.
  AppState.addEventListener('change', (st) => {
    if (st !== 'background' || !get().current || videoOwnsNowPlaying) return;
    setTimeout(() => claimAudioSession(), 300);
    setTimeout(() => claimAudioSession(), 1500);
  });
  const saved = kvGet<{ queue: Track[]; cursor: number; order: number[]; title: string } | null>('player.session', null);
  if (saved?.queue?.length && settings().resumeOnStart) {
    set({ queue: saved.queue, order: saved.order, cursor: saved.cursor, queueTitle: saved.title, current: saved.queue[saved.order[saved.cursor]] });
  }
}

const persist = () => {
  const s = get();
  kvSet('player.session', { queue: s.queue.slice(0, 300), order: s.order.slice(0, 300), cursor: s.cursor, title: s.queueTitle });
};

const trackAt = (cursor: number) => {
  const s = get();
  const i = s.order[cursor];
  return i == null ? undefined : s.queue[i];
};

function nextCursor(from = get().cursor): number | null {
  const s = get();
  if (s.repeat === 'one') return from;
  if (from + 1 < s.order.length) return from + 1;
  return s.repeat === 'all' && s.order.length ? 0 : null;
}

/** A file on the phone for this song: downloaded by the user, or preloaded from the queue. */
function localSource(t: Track): { src: AudioSource; kind: 'download' | 'preload'; loudnessDb?: number } | null {
  const rec = getSong(t.id);
  if (rec?.filePath && rec.downloadState === 'done') {
    const f = new File(rec.filePath);
    if (f.exists) return { src: { uri: f.uri, name: t.title }, kind: 'download' };
  }
  const pre = preloadedFile(t.id);
  return pre ? { src: { uri: pre.uri, name: t.title }, kind: 'preload', loudnessDb: pre.loudnessDb } : null;
}

async function sourceFor(t: Track): Promise<{ src: AudioSource; stream?: Stream; local?: 'download' | 'preload'; loudnessDb?: number }> {
  const local = localSource(t);
  if (local) {
    if (local.kind === 'preload') touchPreload(t.id);
    return { src: local.src, local: local.kind, loudnessDb: local.loudnessDb };
  }
  const stream = await Promise.race([
    resolveStream(t.id, settings().quality),
    new Promise<never>((_, rej) => setTimeout(() => rej(new Error('Timed out finding a stream')), 30_000)),
  ]);
  return { src: { uri: stream.url, name: t.title }, stream };
}

/** A source that is ready without any network call, or null. */
function cachedSource(t: Track): AudioSource | null {
  const local = localSource(t);
  if (local) return local.src;
  const hit = peekStream(t.id, settings().quality);
  return hit ? { uri: hit.url, name: t.title } : null;
}

function lockScreen(t: Track) {
  // Expo Go has no background playback service (config plugin), so binding fails there. While
  // casting, the Cast notification is the lock-screen player.
  if (!pl || !isOwnBuild || castOut) return;
  try {
    pl.setActiveForLockScreen(
      true,
      { title: t.title, artist: artistNames(t.artists), albumTitle: t.album?.name, artworkUrl: t.thumb },
      { showNextTrack: true, showPreviousTrack: true },
    );
  } catch {}
}

let userVolume = 1;
/** Loudness of the playing song (from its stream, or saved with its preloaded file). */
let curLoudness: number | undefined;
function applyVolume() {
  if (castOut) {
    castOut.setVolume(userVolume);
    return;
  }
  if (!pl) return;
  const db = curLoudness;
  const norm = settings().normalizeVolume && db != null && db > 0 ? Math.max(0.3, Math.pow(10, -db / 20)) : 1;
  pl.volume = norm * userVolume;
}

/** In-app volume (0–1), applied on top of loudness normalisation. */
export function setVolume(v: number) {
  userVolume = Math.min(1, Math.max(0, v));
  set({ volume: userVolume });
  applyVolume();
}

function finishListen() {
  const t = get().current;
  if (t && listenedMs > 5000 && settings().localTracking) recordPlay(t.id, listenedMs);
  listenedMs = 0;
}

async function beginTrack(t: Track, stream?: Stream, loudnessDb = stream?.loudnessDb ?? preloadedFile(t.id)?.loudnessDb) {
  finishListen();
  if (finishedId === t.id) finishedId = null;
  upsertSong(t);
  startedAt = Date.now();
  scrobbled = false;
  lastTick = 0;
  set({ current: t, stream, position: 0, duration: t.duration ?? 0, segments: [], error: undefined });
  lockScreen(t);
  curLoudness = loudnessDb;
  applyVolume();
  lastfmNowPlaying(t);
  persist();
  sponsorSegments(t.id).then((segments) => get().current?.id === t.id && set({ segments }));
  maybeExtendRadio();
}

/** Loads the track at `cursor` and rebuilds the native window around it. */
async function loadCursor(cursor: number, autoplay = true, at = 0, auto = false) {
  if (castOut) return castCursor(cursor, autoplay, at);
  const token = ++loadToken;
  const t = trackAt(cursor);
  if (!t) return;
  // Offline, the queue moving on by itself skips to the next song saved on the phone instead of
  // waiting for a stream that can't come. (A song the user picks still tries, and says why it can't.)
  if (auto && isOffline() && !localSource(t) && skipToLocal(cursor)) return;
  set({ cursor, current: t, buffering: true, error: undefined });
  loading = true;
  try {
    const p = ensure();
    const { src, stream, local, loudnessDb } = await sourceFor(t);
    if (token !== loadToken) return;
    // Keep the song before this one loaded behind it when that costs nothing (downloaded, or its
    // stream is still cached), so Previous on the lock screen and Dynamic Island has somewhere to go.
    const before = cursor > 0 && get().repeat !== 'one' ? trackAt(cursor - 1) : undefined;
    const beforeSrc = before && before.id !== t.id ? cachedSource(before) : null;
    quiet();
    p.clear();
    if (before && beforeSrc) {
      p.add(beforeSrc);
      p.add(src);
      p.skipTo(1);
      slots = [before.id, t.id];
    } else {
      p.add(src);
      slots = [t.id];
    }
    localSlots = new Set([...(before && beforeSrc && localSource(before) ? [before.id] : []), ...(local ? [t.id] : [])]);
    finishedId = null;
    loading = false;
    p.loop = get().repeat === 'one' ? 'single' : 'none';
    p.playbackRate = settings().playbackSpeed;
    await beginTrack(t, stream, loudnessDb ?? stream?.loudnessDb);
    if (at > 0) {
      p.seekTo(at);
      set({ position: at });
    }
    if (autoplay) playNow();
    if (autoplay && stream) watchStart(t, token, stream);
    if (autoplay && local === 'preload') watchLocal(t, token, cursor);
    prefetchNext();
  } catch (e) {
    if (token !== loadToken) return;
    loading = false;
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(`[player] could not play ${t.title} (${t.id}):`, msg);
    if (auto && isOffline() && skipToLocal(cursor)) return;
    set({ buffering: false, error: `Couldn’t play: ${msg}` });
  }
}

/** Ids in the native window that play from a file on the phone (not over the network). */
let localSlots = new Set<string>();

/**
 * Jumps from `cursor` to the next song in the queue that is saved on the phone (downloaded or
 * preloaded). False when there is none.
 */
function skipToLocal(cursor: number): boolean {
  const s = get();
  for (let c = cursor + 1; c < s.order.length; c++) {
    const t = trackAt(c);
    if (t && localSource(t)) {
      console.warn(`[player] offline: skipping to ${t.title}, which is saved on the phone`);
      void loadCursor(c, true, 0, true);
      return true;
    }
  }
  return false;
}

/** A preloaded file that doesn't start is broken: forget it and stream the song instead. */
function watchLocal(t: Track, token: number, cursor: number) {
  const since = Date.now();
  setTimeout(() => {
    const s = get();
    if (token !== loadToken || s.current?.id !== t.id || s.position > 0.5 || castOut || pausedAt > since) return;
    console.warn(`[player] preloaded file did not start for ${t.title} (${t.id}); streaming it instead`);
    dropPreload(t.id);
    void loadCursor(cursor, true);
  }, 6000);
}

/** A song finished preloading: if it is the next one, put its file in the native queue. */
export function onPreloaded(id: string) {
  if (castOut || !pl || prefetching) return;
  const nc = nextCursor();
  if (nc != null && trackAt(nc)?.id === id) void prefetchNext();
}

/**
 * A stream that never starts (YouTube refusing the audio URL) gives no error from the native player:
 * it just stays at 0. Say so in the log and on screen instead of looking like it is playing.
 */
/** Song id and how many other stream routes were tried for it after one didn't start. */
let stallRetry = { id: '', n: 0 };
/** When the user last paused: a song paused before it started isn't a refused stream. */
let pausedAt = 0;

/**
 * A stream that never starts (YouTube refusing the media itself) gives no error from the native
 * player: it just stays at 0. Rule that stream's route out and load the song again, which takes the
 * next route (account visionOS → anonymous visionOS → plain file). Only when those fail too, say so.
 */
function watchStart(t: Track, token: number, stream: Stream) {
  const since = Date.now();
  setTimeout(() => {
    const s = get();
    if (token !== loadToken || s.current?.id !== t.id || s.position > 0.5 || castOut || pausedAt > since) return;
    const client = /[?&/]c[=/]([^&/]+)/.exec(stream.url)?.[1] ?? '?';
    console.warn(`[player] stream did not start for ${t.title} (${t.id}): ${stream.route ?? '?'}, client ${client}, itag ${stream.itag}, ${stream.mime}`);
    if (stallRetry.id !== t.id) stallRetry = { id: t.id, n: 0 };
    streamFailed(t.id, stream);
    if (stallRetry.n < 2) {
      stallRetry.n++;
      console.warn(`[player] trying another stream for ${t.title} (attempt ${stallRetry.n + 1})`);
      void loadCursor(s.cursor, true);
      return;
    }
    set({ buffering: false, error: 'Couldn’t play: YouTube refused this stream. Try again later, or sign in again in Settings → Accounts.' });
  }, 10_000);
}

let prefetching = false;
async function prefetchNext() {
  if (castOut) {
    void castFill(castOut);
    return;
  }
  if (prefetching || !pl) return;
  const nc = nextCursor();
  if (nc == null || get().repeat === 'one') return;
  const t = trackAt(nc);
  if (!t) return;
  // Already queued natively: keep it, unless it streams and its preloaded file is now ready.
  if (slots[pl.currentIndex + 1] === t.id && (localSlots.has(t.id) || !localSource(t))) return;
  prefetching = true;
  let failed = false;
  const token = loadToken;
  try {
    const { src, local } = await sourceFor(t);
    // A new song was picked, or the queue changed, while this was loading: drop it.
    const again = nextCursor();
    if (token !== loadToken || again == null || trackAt(again)?.id !== t.id || !pl) return;
    // Drop anything after current, then append the new next track.
    quiet();
    const curNow = pl.currentIndex;
    while (pl.trackCount > curNow + 1) {
      pl.remove(pl.trackCount - 1);
      slots.pop();
    }
    pl.add(src);
    slots.push(t.id);
    if (local) localSlots.add(t.id);
    else localSlots.delete(t.id);
    trimBehind();
  } catch {
    // resolve failure: loadCursor will retry when we get there
    failed = true;
  } finally {
    prefetching = false;
  }
  // The queue may have moved on during the load; make sure the right song is preloaded.
  const want = nextCursor();
  const wantT = want != null ? trackAt(want) : undefined;
  const nextSlot = pl ? slots[pl.currentIndex + 1] : undefined;
  // Wrong song queued next, or it streams while its preloaded file is now ready.
  const stale = !!wantT && (nextSlot !== wantT.id || (!localSlots.has(wantT.id) && !!localSource(wantT)));
  if (!failed && pl && stale && get().repeat !== 'one') void Promise.resolve().then(prefetchNext);
}

/**
 * Keeps at most one previous track behind the current one. On iOS, expo-audio rebuilds the whole
 * native queue when a track before the current one is removed, which restarts the current song
 * from 0 — so there it is done only while paused, and the position is put back afterwards.
 */
function trimBehind() {
  if (!pl || pl.currentIndex <= 1) return;
  if (Platform.OS === 'ios' && pl.playing) return;
  const at = Platform.OS === 'ios' ? pl.currentTime : 0;
  quiet();
  while (pl.currentIndex > 1) {
    pl.remove(0);
    slots.shift();
  }
  if (at > 0) pl.seekTo(at);
}

/**
 * The native playlist reports index changes for our own edits too (clear, add, trimming the
 * previous slot). Only a change to a different song than the current one is a real advance,
 * and the new cursor comes from the song id, never from index arithmetic.
 */
function onTrackChanged({ currentIndex }: { currentIndex: number; previousIndex: number }) {
  // Events can be late: trust only the index the native player has right now.
  if (!pl || pl.currentIndex !== currentIndex) return;
  syncFromNative();
}

/** Points the queue at whatever song the native player is actually playing. */
function syncFromNative() {
  if (!pl || castOut || loading || Date.now() < quietUntil) return;
  const id = slots[pl.currentIndex];
  const s = get();
  if (!id || s.current?.id === id) return;
  const nc = nextCursor();
  let cursor = nc != null && trackAt(nc)?.id === id ? nc : -1;
  if (cursor < 0 && s.cursor > 0 && trackAt(s.cursor - 1)?.id === id) cursor = s.cursor - 1;
  if (cursor < 0) cursor = s.order.findIndex((qi) => s.queue[qi]?.id === id);
  if (cursor < 0) return;
  set({ cursor });
  const track = trackAt(cursor);
  // Offline, a streamed song can't start: go to the next one saved on the phone.
  if (track && isOffline() && !localSlots.has(id) && skipToLocal(cursor)) return;
  if (track) beginTrack(track);
  prefetchNext();
}

/** Song id whose end was already handled, so repeated "finished" statuses don't skip again. */
let finishedId: string | null = null;

function onStatus(st: AudioPlaylistStatus) {
  // The local player is paused while casting; its statuses say nothing about the music.
  if (castOut) return;
  const now = Date.now();
  if (st.playing && lastTick) listenedMs += now - lastTick;
  if (!st.playing && get().playing && !loading) trimBehind();
  lastTick = st.playing ? now : 0;
  set({ playing: st.playing, buffering: st.isBuffering && !st.isLoaded, position: st.currentTime, duration: st.duration || get().duration });

  const s = get();
  if (s.current && !scrobbled && s.duration > 30 && (listenedMs > s.duration * 500 || listenedMs > 240_000)) {
    scrobbled = true;
    lastfmScrobble(s.current, startedAt);
  }
  const seg = s.segments.find((g) => st.currentTime >= g.start && st.currentTime < g.end - 0.5);
  if (seg) pl?.seekTo(seg.end);

  // The native playlist moves on by itself when the next song is preloaded; only step in at its end.
  syncFromNative();
  const endedId = slots[st.currentIndex];
  const atEnd = st.duration > 0 && st.currentTime >= st.duration - 1.5;
  if (st.didJustFinish && atEnd && !loading && Date.now() >= quietUntil && endedId && endedId === get().current?.id && finishedId !== endedId && st.currentIndex >= st.trackCount - 1 && get().repeat !== 'one') {
    finishedId = endedId;
    const nc = nextCursor();
    if (nc != null) loadCursor(nc, true, 0, true);
    else finishListen();
  }
}

async function maybeExtendRadio() {
  const s = get();
  if (!settings().autoplayRadio || s.repeat !== 'off' || s.cursor < s.order.length - 2 || !s.current) return;
  const seed = s.current.id;
  if (s.radioSeed === seed) return;
  set({ radioSeed: seed });
  try {
    const { tracks } = await upNext(seed);
    const known = new Set(get().queue.map((t) => t.id));
    const fresh = tracks.filter((t) => !known.has(t.id));
    if (fresh.length) addToQueue(fresh, false);
  } catch {
    // radio is best effort
  }
}

// ── public API ────────────────────────────────────────────────────────────

export async function playQueue(tracks: Track[], startIndex = 0, title = '', opts: { shuffle?: boolean } = {}) {
  if (!tracks.length) return;
  const order = tracks.map((_, i) => i);
  let cursor = startIndex;
  if (opts.shuffle) {
    shuffleInPlace(order);
    cursor = 0;
  }
  set({ queue: tracks, order, cursor, queueTitle: title, shuffle: !!opts.shuffle, radioSeed: undefined });
  await loadCursor(cursor);
}

/** Plays one track and fills the queue with its radio (YouTube Music's Up Next). */
export async function playRadio(t: Track) {
  await playQueue([t], 0, `${t.title} radio`);
  try {
    const { tracks } = await upNext(t.id);
    const rest = tracks.filter((x) => x.id !== t.id);
    if (get().current?.id === t.id) addToQueue(rest, false);
  } catch {
    // keep single track
  }
}

export function addToQueue(tracks: Track[], next: boolean) {
  const s = get();
  if (!s.queue.length) {
    playQueue(tracks, 0, 'Queue');
    return;
  }
  const base = s.queue.length;
  const queue = [...s.queue, ...tracks];
  const added = tracks.map((_, i) => base + i);
  const order = [...s.order];
  if (next) order.splice(s.cursor + 1, 0, ...added);
  else order.push(...added);
  set({ queue, order });
  persist();
  prefetchNext();
}

export function removeFromQueue(cursorPos: number) {
  const s = get();
  if (cursorPos === s.cursor) return;
  const order = s.order.filter((_, i) => i !== cursorPos);
  set({ order, cursor: cursorPos < s.cursor ? s.cursor - 1 : s.cursor });
  persist();
  prefetchNext();
}

export function moveInQueue(from: number, to: number) {
  const s = get();
  const order = [...s.order];
  const [x] = order.splice(from, 1);
  order.splice(to, 0, x);
  let cursor = s.cursor;
  if (from === s.cursor) cursor = to;
  else if (from < s.cursor && to >= s.cursor) cursor--;
  else if (from > s.cursor && to <= s.cursor) cursor++;
  set({ order, cursor });
  persist();
  prefetchNext();
}

export function clearUpcoming() {
  const s = get();
  set({ order: s.order.slice(0, s.cursor + 1) });
  persist();
}

/** Swaps everything after the playing song for `tracks` (a queue mix chip). */
export function replaceUpcoming(tracks: Track[]) {
  const s = get();
  if (!s.current) return;
  const id = s.current.id;
  set({ order: s.order.slice(0, s.cursor + 1) });
  addToQueue(tracks.filter((t) => t.id !== id), false);
}

export function togglePlay() {
  const s = get();
  if (castOut) {
    if (!s.current) return;
    if (castLoadedId !== s.current.id) void castCursor(s.cursor, true);
    else if (s.playing) pause();
    else castOut.play();
    return;
  }
  if (!pl || !pl.trackCount) {
    if (s.current) loadCursor(s.cursor);
    return;
  }
  if (s.playing) pause();
  else playNow();
}

export const pause = () => {
  pausedAt = Date.now();
  return castOut ? castOut.pause() : pl?.pause();
};

export function next() {
  const s = get();
  const target = s.cursor + 1 < s.order.length ? s.cursor + 1 : s.repeat !== 'off' && s.order.length ? 0 : null;
  if (target == null) return;
  finishListen();
  loadCursor(target);
}

export function previous() {
  const s = get();
  if (s.position > 3 || s.cursor === 0) {
    seek(0);
    return;
  }
  finishListen();
  loadCursor(s.cursor - 1);
}

export const seek = (seconds: number) => (castOut ? castOut.seek(Math.max(0, seconds)) : pl?.seekTo(Math.max(0, seconds)));
export const skipTo = (cursorPos: number) => {
  finishListen();
  loadCursor(cursorPos);
};

export function setRepeat(r: Repeat) {
  set({ repeat: r });
  if (pl) pl.loop = r === 'one' ? 'single' : 'none';
  prefetchNext();
}

export function toggleShuffle() {
  const s = get();
  const curQi = s.order[s.cursor];
  let order: number[];
  if (!s.shuffle) {
    const rest = s.order.filter((_, i) => i !== s.cursor);
    shuffleInPlace(rest);
    order = [curQi, ...rest];
    set({ shuffle: true, order, cursor: 0 });
  } else {
    order = s.queue.map((_, i) => i);
    set({ shuffle: false, order, cursor: curQi });
  }
  persist();
  prefetchNext();
}

export function setSpeed(rate: number) {
  settings().set('playbackSpeed', rate);
  castOut?.setRate(rate);
  if (pl) pl.playbackRate = rate;
}

export function setSleepTimer(minutes: number | null) {
  if (sleepTimer) clearTimeout(sleepTimer);
  sleepTimer = null;
  if (!minutes) {
    set({ sleepAt: undefined });
    return;
  }
  const at = Date.now() + minutes * 60_000;
  set({ sleepAt: at });
  sleepTimer = setTimeout(() => {
    pause();
    set({ sleepAt: undefined });
  }, minutes * 60_000);
}

/** A video is taking over the screen and the Now Playing controls: pause music and let go of them. */
export function yieldToVideo() {
  videoOwnsNowPlaying = true;
  castOut?.pause();
  if (!pl) return;
  pl.pause();
  try {
    pl.setActiveForLockScreen(false);
  } catch {}
}

/** The video closed: music owns the lock screen and Dynamic Island again (still paused). */
export function reclaimNowPlaying() {
  videoOwnsNowPlaying = false;
  // expo-video may still be re-evaluating after the video paused or closed: claim now and again.
  claimAudioSession();
  setTimeout(() => claimAudioSession(), 400);
}

export function stop() {
  finishListen();
  castOut?.stop();
  castLoadedId = null;
  pl?.pause();
  pl?.clearLockScreenControls();
  pl?.clear();
  slots = [];
  set({ queue: [], order: [], cursor: 0, current: undefined, playing: false, position: 0, duration: 0 });
  persist();
}

/** Upcoming tracks in play order, with their position inside `order`. */
export function upcoming(): { track: Track; pos: number }[] {
  const s = get();
  return s.order.map((qi, pos) => ({ track: s.queue[qi], pos })).filter((x) => x.track);
}

function shuffleInPlace<T>(a: T[]) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
}

/** Remote control hook for Listen Together: apply a host's state without echoing it back. */
export const remote = {
  async load(t: Track, positionSec: number, play: boolean) {
    if (get().current?.id !== t.id) await playQueue([t], 0, 'Listen Together');
    seek(positionSec);
    if (play) playNow();
    else pause();
  },
  seek: (s: number) => seek(s),
  play: () => playNow(),
  pause: () => pause(),
};
