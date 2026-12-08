import { createAudioPlaylist, setAudioModeAsync, type AudioPlaylist, type AudioPlaylistStatus, type AudioSource } from 'expo-audio';
import { File } from 'expo-file-system';
import { AppState, Platform } from 'react-native';
import { create } from 'zustand';

import { getSong, kvGet, kvSet, recordPlay, upsertSong } from './db';
import { lastfmNowPlaying, lastfmScrobble, sponsorSegments, type Segment } from './services';
import { isOwnBuild } from './env';
import { settings } from './settings';
import { artistNames, type Track } from './types';
import { peekStream, resolveStream, upNext, type Stream } from './yt/client';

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

async function sourceFor(t: Track): Promise<{ src: AudioSource; stream?: Stream }> {
  const rec = getSong(t.id);
  if (rec?.filePath && rec.downloadState === 'done') {
    const f = new File(rec.filePath);
    if (f.exists) return { src: { uri: f.uri, name: t.title } };
  }
  const stream = await Promise.race([
    resolveStream(t.id, settings().quality),
    new Promise<never>((_, rej) => setTimeout(() => rej(new Error('Timed out finding a stream')), 30_000)),
  ]);
  return { src: { uri: stream.url, name: t.title }, stream };
}

/** A source that is ready without any network call, or null. */
function cachedSource(t: Track): AudioSource | null {
  const rec = getSong(t.id);
  if (rec?.filePath && rec.downloadState === 'done') {
    const f = new File(rec.filePath);
    if (f.exists) return { uri: f.uri, name: t.title };
  }
  const hit = peekStream(t.id, settings().quality);
  return hit ? { uri: hit.url, name: t.title } : null;
}

function lockScreen(t: Track) {
  // Expo Go has no background playback service (config plugin), so binding fails there.
  if (!pl || !isOwnBuild) return;
  try {
    pl.setActiveForLockScreen(
      true,
      { title: t.title, artist: artistNames(t.artists), albumTitle: t.album?.name, artworkUrl: t.thumb },
      { showNextTrack: true, showPreviousTrack: true },
    );
  } catch {}
}

let userVolume = 1;
function applyVolume(stream = get().stream) {
  if (!pl) return;
  const db = stream?.loudnessDb;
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

async function beginTrack(t: Track, stream?: Stream) {
  finishListen();
  if (finishedId === t.id) finishedId = null;
  upsertSong(t);
  startedAt = Date.now();
  scrobbled = false;
  lastTick = 0;
  set({ current: t, stream, position: 0, duration: t.duration ?? 0, segments: [], error: undefined });
  lockScreen(t);
  applyVolume(stream);
  lastfmNowPlaying(t);
  persist();
  sponsorSegments(t.id).then((segments) => get().current?.id === t.id && set({ segments }));
  maybeExtendRadio();
}

/** Loads the track at `cursor` and rebuilds the native window around it. */
async function loadCursor(cursor: number, autoplay = true) {
  const token = ++loadToken;
  const t = trackAt(cursor);
  if (!t) return;
  set({ cursor, current: t, buffering: true, error: undefined });
  loading = true;
  try {
    const p = ensure();
    const { src, stream } = await sourceFor(t);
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
    finishedId = null;
    loading = false;
    p.loop = get().repeat === 'one' ? 'single' : 'none';
    p.playbackRate = settings().playbackSpeed;
    await beginTrack(t, stream);
    if (autoplay) playNow();
    if (autoplay && stream) watchStart(t, token, stream);
    prefetchNext();
  } catch (e) {
    if (token !== loadToken) return;
    loading = false;
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(`[player] could not play ${t.title} (${t.id}):`, msg);
    set({ buffering: false, error: `Couldn’t play: ${msg}` });
  }
}

/**
 * A stream that never starts (YouTube refusing the audio URL) gives no error from the native player:
 * it just stays at 0. Say so in the log and on screen instead of looking like it is playing.
 */
function watchStart(t: Track, token: number, stream: Stream) {
  setTimeout(() => {
    const s = get();
    if (token !== loadToken || s.current?.id !== t.id || s.position > 0.5) return;
    const client = /[?&]c=([^&]+)/.exec(stream.url)?.[1] ?? '?';
    console.warn(`[player] stream did not start for ${t.title} (${t.id}): client ${client}, itag ${stream.itag}, ${stream.mime}`);
    set({ buffering: false, error: 'Couldn’t play: YouTube refused this stream. Try again later, or sign in again in Settings → Accounts.' });
  }, 15_000);
}

let prefetching = false;
async function prefetchNext() {
  if (prefetching || !pl) return;
  const nc = nextCursor();
  if (nc == null || get().repeat === 'one') return;
  const t = trackAt(nc);
  if (!t) return;
  if (slots[pl.currentIndex + 1] === t.id) return;
  prefetching = true;
  let failed = false;
  const token = loadToken;
  try {
    const { src } = await sourceFor(t);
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
    trimBehind();
  } catch {
    // resolve failure: loadCursor will retry when we get there
    failed = true;
  } finally {
    prefetching = false;
  }
  // The queue may have moved on during the load; make sure the right song is preloaded.
  const want = nextCursor();
  if (!failed && want != null && pl && slots[pl.currentIndex + 1] !== trackAt(want)?.id && get().repeat !== 'one') void Promise.resolve().then(prefetchNext);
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
  if (!pl || loading || Date.now() < quietUntil) return;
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
  if (track) beginTrack(track);
  prefetchNext();
}

/** Song id whose end was already handled, so repeated "finished" statuses don't skip again. */
let finishedId: string | null = null;

function onStatus(st: AudioPlaylistStatus) {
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
    if (nc != null) loadCursor(nc);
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
  if (!pl || !pl.trackCount) {
    if (s.current) loadCursor(s.cursor);
    return;
  }
  if (s.playing) pl.pause();
  else playNow();
}

export const pause = () => pl?.pause();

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
    pl?.seekTo(0);
    return;
  }
  finishListen();
  loadCursor(s.cursor - 1);
}

export const seek = (seconds: number) => pl?.seekTo(Math.max(0, seconds));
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
    pl?.pause();
    set({ sleepAt: undefined });
  }, minutes * 60_000);
}

/** A video is taking over the screen and the Now Playing controls: pause music and let go of them. */
export function yieldToVideo() {
  videoOwnsNowPlaying = true;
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
    pl?.seekTo(positionSec);
    if (play) playNow();
    else pl?.pause();
  },
  seek: (s: number) => pl?.seekTo(s),
  play: () => playNow(),
  pause: () => pl?.pause(),
};
