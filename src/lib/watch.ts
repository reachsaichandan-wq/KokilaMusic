import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import { isLiked } from './db';
import { next, previous, togglePlay, usePlayer } from './player';
import { likeSong } from './sync';
import { artistNames } from './types';

// Apple Watch remote. The watch app shows what is playing and sends play/pause, skip and like back.
// Only iPhone builds made with the watch app have the WatchBridge native module; on older installs
// and on Android it is null and everything here does nothing, so the same OTA update runs everywhere.

type Value = string | number | boolean;
type WatchBridge = {
  isSupported(): boolean;
  update(state: Record<string, Value>): void;
  addListener(event: 'onCommand', listener: (e: { cmd: string }) => void): { remove(): void };
};

const bridge = Platform.OS === 'ios' ? requireOptionalNativeModule<WatchBridge>('WatchBridge') : null;

/** What was last sent, to skip identical updates (the player store changes several times a second). */
let lastKey = '';
let sentPosition = 0;
let sentAt = 0;
let likedId = '';
let liked = false;

function refreshLiked(force = false) {
  const id = usePlayer.getState().current?.id ?? '';
  if (!force && id === likedId) return;
  likedId = id;
  liked = id ? isLiked(id) : false;
}

function push(force = false) {
  if (!bridge) return;
  const s = usePlayer.getState();
  const t = s.current;
  if (!t) {
    if (lastKey !== 'idle' || force) bridge.update({ idle: true });
    lastKey = 'idle';
    return;
  }
  refreshLiked();
  const duration = s.duration || t.duration || 0;
  const key = [t.id, s.playing, liked, Math.round(duration)].join('|');
  const now = Date.now() / 1000;
  // The watch moves the progress bar on its own; resend only when the real position has drifted
  // from that (a seek, buffering, a skip within the song).
  const expected = sentPosition + (s.playing ? now - sentAt : 0);
  const drift = Math.abs(s.position - expected) > 3;
  if (!force && key === lastKey && !drift) return;
  lastKey = key;
  sentPosition = s.position;
  sentAt = now;
  bridge.update({
    title: t.title,
    artist: artistNames(t.artists),
    artwork: t.thumb ?? '',
    playing: s.playing,
    liked,
    position: s.position,
    duration,
    at: now,
  });
}

let started = false;

/** Starts sending now playing to the watch and listening for its commands (once). */
export function startWatchBridge() {
  if (started || !bridge) return;
  started = true;
  try {
    if (!bridge.isSupported()) return;
  } catch {
    return;
  }
  bridge.addListener('onCommand', ({ cmd }) => {
    const t = usePlayer.getState().current;
    if (cmd === 'toggle') togglePlay();
    else if (cmd === 'next') next();
    else if (cmd === 'previous') previous();
    else if (cmd === 'like' && t) {
      likeSong(t, !isLiked(t.id));
      refreshLiked(true);
    }
    push(true);
  });
  usePlayer.subscribe(() => push());
  // A like made on the phone doesn't touch the player store; check for it now and then.
  setInterval(() => {
    const before = liked;
    refreshLiked(true);
    if (liked !== before) push();
  }, 5000);
  push(true);
}
