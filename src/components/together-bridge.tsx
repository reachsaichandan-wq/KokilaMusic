import { useEffect, useRef } from 'react';

import { remote, usePlayer } from '@/lib/player';
import { fromTrackInfo, isHost, send, serverNow, setRemoteHandler, toTrackInfo, useTogether } from '@/lib/together';

/** Room events after which the host re-sends what is playing (a newcomer, a new host, a reconnect). */
const REPUBLISH = new Set(['room_created', 'user_joined', 'user_reconnected', 'reconnected', 'host_changed']);
/** A guest further off than this from the host is corrected. */
const DRIFT_S = 1.5;

/**
 * Keeps the local player and a Listen Together room in step.
 * Host: broadcasts play / pause / seek / change_track, and the full state whenever someone joins.
 * Guest: applies what the host (via the server) sends, and re-checks its position every 20 s.
 */
export function TogetherBridge() {
  const inRoom = useTogether((s) => s.status === 'in_room');
  const applying = useRef(false);

  useEffect(() => {
    if (!inRoom) return;
    const apply = async (run: () => Promise<void> | void) => {
      applying.current = true;
      try {
        await run();
      } finally {
        setTimeout(() => { applying.current = false; }, 600);
      }
    };

    setRemoteHandler(({ type, payload: p }) => {
      if (isHost()) {
        if (REPUBLISH.has(type)) publish();
        return;
      }
      void apply(async () => {
        if (type === 'join_approved' || type === 'reconnected') {
          const s = p.state ?? {};
          if (s.currentTrack?.id) await follow(s.currentTrack, s.position, s.lastUpdate, !!s.isPlaying);
        } else if (type === 'sync_state') {
          if (p.currentTrack?.id) await follow(p.currentTrack, p.position, p.lastUpdate, !!p.isPlaying);
        } else if (type === 'sync_playback') {
          const stamp = p.serverTime || p.capturedAtServerTime;
          switch (p.action) {
            case 'play':
              remote.seek(lagged(p.position, stamp, true));
              remote.play();
              break;
            case 'pause':
              remote.pause();
              remote.seek(lagged(p.position, stamp, false));
              break;
            case 'seek':
              remote.seek(lagged(p.position, stamp, usePlayer.getState().playing));
              break;
            case 'change_track':
              if (p.trackInfo?.id) await follow(p.trackInfo, p.position, stamp, true);
              break;
          }
        }
      });
    });

    // Joining (or becoming host) happened before this handler existed: catch up now.
    if (isHost()) publish();
    else send('request_sync');
    // Guests re-check against the room now and then; small differences are left alone.
    const tick = setInterval(() => {
      if (!isHost()) send('request_sync');
    }, 20_000);
    return () => {
      clearInterval(tick);
      setRemoteHandler(null);
    };
  }, [inRoom]);

  // Host: local changes go to the room.
  useEffect(() => {
    if (!inRoom) return;
    let last = usePlayer.getState();
    return usePlayer.subscribe((s) => {
      const prev = last;
      last = s;
      if (!isHost() || applying.current || !s.current) return;
      const base = { position: Math.round(s.position * 1000), serverTime: serverNow() };
      if (s.current.id !== prev.current?.id) {
        // A new song starts from the top (the old song's position may still be in the state).
        send('playback_action', { action: 'change_track', trackId: s.current.id, trackInfo: toTrackInfo(s.current), position: 0, serverTime: serverNow() });
      } else if (s.playing !== prev.playing && !s.buffering) {
        send('playback_action', { action: s.playing ? 'play' : 'pause', trackId: s.current.id, ...base });
      } else if (Math.abs(s.position - prev.position) > 3) {
        send('playback_action', { action: 'seek', trackId: s.current.id, ...base });
      }
    });
  }, [inRoom]);

  return null;
}

/** Host: tell the room exactly what is playing and where. */
function publish() {
  const s = usePlayer.getState();
  if (!s.current) return;
  const now = serverNow();
  const position = Math.round(s.position * 1000);
  send('playback_action', { action: 'change_track', trackId: s.current.id, trackInfo: toTrackInfo(s.current), position, serverTime: now });
  send('playback_action', { action: s.playing ? 'play' : 'pause', trackId: s.current.id, position, serverTime: now });
}

/** Guest: be on the host's song, at the host's point, playing or paused like the host. */
async function follow(info: any, posMs: number | undefined, stamp: number | undefined, playing: boolean) {
  const s = usePlayer.getState();
  const want = lagged(posMs, stamp, playing);
  if (s.current?.id === info.id) {
    if (Math.abs(s.position - want) > DRIFT_S) remote.seek(want);
    if (playing && !s.playing) remote.play();
    if (!playing && s.playing) remote.pause();
    return;
  }
  await remote.load(fromTrackInfo(info), want, playing);
  // Loading the stream took a moment; catch up with the host once it is ready.
  if (playing) remote.seek(lagged(posMs, stamp, true));
}

/** Position in seconds, moved forward by the time since the server stamped it. */
function lagged(posMs = 0, stampedAt?: number, playing?: boolean) {
  const drift = playing && stampedAt ? Math.max(0, serverNow() - stampedAt) : 0;
  return (Number(posMs) + drift) / 1000;
}
