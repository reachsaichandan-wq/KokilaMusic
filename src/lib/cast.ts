import { Alert, Linking, NativeModules, Platform } from 'react-native';

import { tr } from './i18n';
import { onCastProgress, onCastStatus, startCasting, stopCasting, type CastMedia, type CastOutput, type CastStatus } from './player';
import { artistNames, type Track } from './types';

// Chromecast, Android only (iOS has AirPlay). This is the one place that loads
// react-native-google-cast: builds made before it was added have no Cast native code, and an update
// over the air still runs on them, so without the native module every export here does nothing.

type GoogleCast = typeof import('react-native-google-cast');
type Session = import('react-native-google-cast').CastSession;

const lib: GoogleCast | null =
  Platform.OS === 'android' && NativeModules.RNGCCastContext
    ? // eslint-disable-next-line @typescript-eslint/no-require-imports
      (require('react-native-google-cast') as GoogleCast)
    : null;

/** True when this build can cast to a Chromecast itself. */
export const canCast = !!lib;

/** The native Cast button, mounted (invisibly) so the Cast dialog can be opened from our own button. */
export const NativeCastButton = lib?.CastButton ?? null;

let subs: { remove(): void }[] = [];
let session: Session | null = null;
type Status = import('react-native-google-cast').MediaStatus;
type Item = import('react-native-google-cast').MediaQueueItem;
let last: Status | null = null;

const idOf = (item?: { mediaInfo?: { customData?: object } | null } | null) =>
  (item?.mediaInfo?.customData as { id?: string } | undefined)?.id;

function item(t: Track, media: CastMedia): Item {
  return {
    autoplay: true,
    // Start fetching the next song this many seconds before the current one ends.
    preloadTime: 20,
    mediaInfo: {
      contentUrl: media.url,
      contentType: media.mime,
      streamType: 'buffered' as never,
      streamDuration: t.duration || undefined,
      metadata: {
        type: 'musicTrack',
        title: t.title,
        artist: artistNames(t.artists),
        albumTitle: t.album?.name,
        images: t.thumb ? [{ url: t.thumb }] : [],
      } as never,
      customData: { id: t.id },
    },
  };
}

function output(s: Session, device: string): CastOutput {
  const client = s.client;
  const ignore = () => {};
  /** The receiver's queue around its current item, from the last status. */
  const around = async () => {
    const st = last ?? (await client.getMediaStatus().catch(() => null));
    const items = st?.queueItems ?? [];
    const at = items.findIndex((x) => x.itemId === st?.currentItemId);
    return { items, at };
  };
  return {
    device,
    async load(t, media, at, play, rate) {
      last = null;
      const it = item(t, media);
      await client.loadMedia({ autoplay: play, startTime: at, playbackRate: rate, mediaInfo: it.mediaInfo, queueData: { items: [it], startIndex: 0 } });
    },
    async queueNext(t, media) {
      const { items, at } = await around();
      if (at < 0) return;
      if (idOf(items[at + 1]) === t.id) return;
      // 0 is the Cast SDK's "no item": insert at the end. (null would crash the native int.)
      await client.queueInsertItem(item(t, media), items[at + 1]?.itemId ?? 0);
    },
    async queuePrevious(t, media) {
      const { items, at } = await around();
      if (at < 0) return;
      if (at > 0 && idOf(items[at - 1]) === t.id) return;
      if (items[at].itemId == null) return;
      await client.queueInsertItem(item(t, media), items[at].itemId);
    },
    refresh: () => void client.requestStatus().catch(ignore),
    play: () => void client.play().catch(ignore),
    pause: () => void client.pause().catch(ignore),
    seek: (seconds) => void client.seek({ position: seconds }).catch(ignore),
    setRate: (rate) => void client.setPlaybackRate(rate).catch(ignore),
    setVolume: (v) => void client.setStreamVolume(v).catch(ignore),
    stop: () => void client.stop().catch(ignore),
  };
}

function report(st: Status | null) {
  if (!st) return;
  last = st;
  const cur = st.queueItems?.find((x) => x.itemId === st.currentItemId);
  onCastStatus({
    id: idOf(cur) ?? idOf({ mediaInfo: st.mediaInfo }),
    state: (st.playerState as CastStatus['state']) ?? null,
    idle: (st.idleReason as CastStatus['idle']) ?? null,
    position: st.streamPosition ?? 0,
    duration: st.mediaInfo?.streamDuration,
  });
}

async function attach(s: Session, resumed: boolean) {
  // Started/Resumed and the startup check can report the same session.
  if (session && session.id === s.id) return;
  session = s;
  const device = (await s.getCastDevice().catch(() => null))?.friendlyName || 'TV';
  const now = resumed ? await s.client.getMediaStatus().catch(() => null) : null;
  if (session !== s) return;
  subs.forEach((x) => x.remove());
  last = now;
  subs = [
    s.client.onMediaStatusUpdated(report),
    s.client.onMediaProgressUpdated((position, duration) => onCastProgress(position, duration), 1),
  ];
  const playingId = now?.playerState && now.playerState !== 'idle' ? idOf({ mediaInfo: now.mediaInfo }) : undefined;
  startCasting(output(s, device), resumed, playingId);
}

function detach() {
  subs.forEach((x) => x.remove());
  subs = [];
  session = null;
  last = null;
  stopCasting();
}

/** Starts listening for Cast sessions. Call once at startup. */
export function initCast() {
  if (!lib) return;
  try {
    const sm = lib.CastContext.getSessionManager();
    sm.onSessionStarted((s) => void attach(s, false));
    sm.onSessionResumed((s) => void attach(s, true));
    sm.onSessionEnded(() => detach());
    // Suspended (the Wi-Fi dropped for a moment) is usually followed by Resumed: keep casting.
    // A session that survived an app restart.
    sm.getCurrentCastSession()
      .then((s) => s && attach(s, true))
      .catch(() => {});
  } catch (e) {
    console.warn('[cast] could not start:', e instanceof Error ? e.message : e);
  }
}

/** Android's own screens for picking where sound goes, best first. */
const OUTPUT_SCREENS = ['android.settings.CAST_SETTINGS', 'android.settings.panel.action.VOLUME', 'android.settings.BLUETOOTH_SETTINGS'];

async function openSystemOutputPicker() {
  for (const action of OUTPUT_SCREENS) {
    try {
      await Linking.sendIntent(action);
      return;
    } catch {
      // not on this phone (or not visible to this build); try the next one
    }
  }
  Alert.alert(tr('Cast'), tr('To play on a TV or speaker, open Quick Settings and tap Cast.'));
}

/**
 * The player's cast button: the Cast device picker (connect, or control and disconnect an active
 * session). Builds without Cast, or a phone without Google Play services, get Android's own
 * cast/output screen instead.
 */
export async function openCastPicker() {
  if (Platform.OS !== 'android') return;
  if (lib) {
    try {
      if (await lib.CastContext.showCastDialog()) return;
    } catch (e) {
      console.warn('[cast] dialog failed:', e instanceof Error ? e.message : e);
    }
  }
  await openSystemOutputPicker();
}
