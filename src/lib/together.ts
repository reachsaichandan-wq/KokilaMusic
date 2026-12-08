import { gunzipSync, gzipSync } from 'fflate';
import { AppState } from 'react-native';
import { create } from 'zustand';

import { settings } from './settings';
import type { Track } from './types';

/**
 * Listen Together, wire-compatible with the Metrolist rooms (protobuf envelopes over a
 * websocket). Off by default: it uses a third-party relay that sees room codes, display names and
 * the track IDs you play while in a room. No audio passes through it.
 */

// ── tiny protobuf codec ───────────────────────────────────────────────────

type F = 'string' | 'bytes' | 'bool' | 'int64' | 'float' | { msg: Schema } | { rep: Schema | 'string' };
type Schema = Record<string, [number, F]>;

const TRACK: Schema = { id: [1, 'string'], title: [2, 'string'], artist: [3, 'string'], album: [4, 'string'], duration: [5, 'int64'], thumbnail: [6, 'string'], suggestedBy: [7, 'string'] };
const USER: Schema = { userId: [1, 'string'], username: [2, 'string'], isHost: [3, 'bool'], isConnected: [4, 'bool'] };
const ROOM: Schema = { roomCode: [1, 'string'], hostId: [2, 'string'], users: [3, { rep: USER }], currentTrack: [4, { msg: TRACK }], isPlaying: [5, 'bool'], position: [6, 'int64'], lastUpdate: [7, 'int64'], volume: [8, 'float'], queue: [9, { rep: TRACK }], revision: [10, 'int64'] };
const ENVELOPE: Schema = { type: [1, 'string'], payload: [2, 'bytes'], compressed: [3, 'bool'] };
const ACTION: Schema = { action: [1, 'string'], trackId: [2, 'string'], position: [3, 'int64'], trackInfo: [4, { msg: TRACK }], insertNext: [5, 'bool'], queue: [6, { rep: TRACK }], queueTitle: [7, 'string'], volume: [8, 'float'], serverTime: [9, 'int64'], revision: [10, 'int64'], capturedAtServerTime: [11, 'int64'] };

const S: Record<string, Schema> = {
  client_capabilities: { supportsProtobuf: [1, 'bool'], supportsCompression: [2, 'bool'], clientVersion: [3, 'string'] },
  server_capabilities: { supportsProtobuf: [1, 'bool'], supportsCompression: [2, 'bool'], serverVersion: [3, 'string'] },
  create_room: { username: [1, 'string'] },
  join_room: { roomCode: [1, 'string'], username: [2, 'string'] },
  leave_room: {},
  approve_join: { userId: [1, 'string'] },
  reject_join: { userId: [1, 'string'], reason: [2, 'string'] },
  playback_action: ACTION,
  sync_playback: ACTION,
  buffer_ready: { trackId: [1, 'string'] },
  kick_user: { userId: [1, 'string'], reason: [2, 'string'] },
  transfer_host: { newHostId: [1, 'string'] },
  ping: { clientTime: [1, 'int64'], sequence: [2, 'int64'] },
  pong: { clientTime: [1, 'int64'], serverReceiveTime: [2, 'int64'], serverSendTime: [3, 'int64'], sequence: [4, 'int64'] },
  chat: { message: [1, 'string'] },
  request_sync: {},
  reconnect: { sessionToken: [1, 'string'] },
  suggest_track: { trackInfo: [1, { msg: TRACK }] },
  approve_suggestion: { suggestionId: [1, 'string'] },
  reject_suggestion: { suggestionId: [1, 'string'], reason: [2, 'string'] },
  room_created: { roomCode: [1, 'string'], userId: [2, 'string'], sessionToken: [3, 'string'] },
  join_request: { userId: [1, 'string'], username: [2, 'string'] },
  join_approved: { roomCode: [1, 'string'], userId: [2, 'string'], sessionToken: [3, 'string'], state: [4, { msg: ROOM }] },
  join_rejected: { reason: [1, 'string'] },
  user_joined: { userId: [1, 'string'], username: [2, 'string'] },
  user_left: { userId: [1, 'string'], username: [2, 'string'] },
  buffer_wait: { trackId: [1, 'string'], waitingFor: [2, { rep: 'string' }] },
  buffer_complete: { trackId: [1, 'string'] },
  error: { code: [1, 'string'], message: [2, 'string'] },
  host_changed: { newHostId: [1, 'string'], newHostName: [2, 'string'] },
  kicked: { reason: [1, 'string'] },
  sync_state: { currentTrack: [1, { msg: TRACK }], isPlaying: [2, 'bool'], position: [3, 'int64'], lastUpdate: [4, 'int64'], queue: [5, { rep: TRACK }], volume: [6, 'float'], revision: [7, 'int64'] },
  reconnected: { roomCode: [1, 'string'], userId: [2, 'string'], state: [3, { msg: ROOM }], isHost: [4, 'bool'] },
  user_reconnected: { userId: [1, 'string'], username: [2, 'string'] },
  user_disconnected: { userId: [1, 'string'], username: [2, 'string'] },
  suggestion_received: { suggestionId: [1, 'string'], fromUserId: [2, 'string'], fromUsername: [3, 'string'], trackInfo: [4, { msg: TRACK }] },
  suggestion_approved: { suggestionId: [1, 'string'], trackInfo: [2, { msg: TRACK }] },
  suggestion_rejected: { suggestionId: [1, 'string'], reason: [2, 'string'] },
};

const te = new TextEncoder();
const td = new TextDecoder();

function varint(out: number[], v: number) {
  let n = BigInt.asUintN(64, BigInt(Math.trunc(v)));
  while (n > 127n) {
    out.push(Number(n & 127n) | 128);
    n >>= 7n;
  }
  out.push(Number(n));
}
const bytesOut = (out: number[], b: Uint8Array) => { varint(out, b.length); for (const x of b) out.push(x); };

export function encode(schema: Schema, obj: Record<string, any>): Uint8Array {
  const out: number[] = [];
  for (const [key, [no, type]] of Object.entries(schema)) {
    const v = obj[key];
    if (v == null || v === '' || v === false || v === 0 || (Array.isArray(v) && !v.length)) continue;
    if (type === 'string') { varint(out, (no << 3) | 2); bytesOut(out, te.encode(v)); }
    else if (type === 'bytes') { varint(out, (no << 3) | 2); bytesOut(out, v); }
    else if (type === 'bool' || type === 'int64') { varint(out, no << 3); varint(out, type === 'bool' ? 1 : v); }
    else if (type === 'float') { varint(out, (no << 3) | 5); const b = new Uint8Array(new Float32Array([v]).buffer); out.push(...b); }
    else if ('msg' in type) { varint(out, (no << 3) | 2); bytesOut(out, encode(type.msg, v)); }
    else for (const each of v as any[]) {
      varint(out, (no << 3) | 2);
      bytesOut(out, type.rep === 'string' ? te.encode(each) : encode(type.rep, each));
    }
  }
  return Uint8Array.from(out);
}

export function decode(schema: Schema, buf: Uint8Array): Record<string, any> {
  const byNo = new Map<number, [string, F]>(Object.entries(schema).map(([k, [n, t]]) => [n, [k, t]]));
  const obj: Record<string, any> = {};
  let p = 0;
  const rv = (): bigint => {
    let r = 0n, s = 0n, b: number;
    do { b = buf[p++]; r |= BigInt(b & 127) << s; s += 7n; } while (b & 128);
    return r;
  };
  while (p < buf.length) {
    const tag = Number(rv());
    const no = tag >> 3, wt = tag & 7;
    const def = byNo.get(no);
    if (wt === 0) { const v = rv(); if (def) obj[def[0]] = def[1] === 'bool' ? v !== 0n : Number(BigInt.asIntN(64, v)); }
    else if (wt === 5) { const v = new DataView(buf.buffer, buf.byteOffset + p, 4).getFloat32(0, true); p += 4; if (def) obj[def[0]] = v; }
    else if (wt === 1) { p += 8; }
    else if (wt === 2) {
      const len = Number(rv());
      const chunk = buf.subarray(p, p + len);
      p += len;
      if (!def) continue;
      const [k, t] = def;
      if (t === 'string') obj[k] = td.decode(chunk);
      else if (t === 'bytes') obj[k] = chunk;
      else if (typeof t === 'object' && 'msg' in t) obj[k] = decode(t.msg, chunk);
      else if (typeof t === 'object' && 'rep' in t) (obj[k] ??= []).push(t.rep === 'string' ? td.decode(chunk) : decode(t.rep, chunk));
    }
  }
  return obj;
}

function frame(type: string, payload: Record<string, any> = {}): Uint8Array {
  const body = encode(S[type] ?? {}, payload);
  const compress = body.length > 100;
  return encode(ENVELOPE, { type, payload: compress ? gzipSync(body) : body, compressed: compress });
}

function unframe(data: ArrayBuffer): { type: string; payload: Record<string, any> } {
  const env = decode(ENVELOPE, new Uint8Array(data));
  let body: Uint8Array = env.payload ?? new Uint8Array();
  if (env.compressed) body = gunzipSync(body);
  return { type: env.type, payload: S[env.type] ? decode(S[env.type], body) : {} };
}

// ── session ───────────────────────────────────────────────────────────────

export interface Member { userId: string; username: string; isHost?: boolean; isConnected?: boolean }
export interface TogetherState {
  status: 'idle' | 'connecting' | 'waiting' | 'in_room' | 'error';
  roomCode?: string;
  userId?: string;
  hostId?: string;
  members: Member[];
  requests: Member[];
  suggestions: { id: string; from: string; track: Track }[];
  log: string[];
  error?: string;
  offsetMs: number;
  /** The connection dropped and is being restored; the room is kept meanwhile. */
  reconnecting?: boolean;
}

export const useTogether = create<TogetherState>(() => ({ status: 'idle', members: [], requests: [], suggestions: [], log: [], offsetMs: 0 }));
const st = () => useTogether.getState();
const put = (p: Partial<TogetherState>) => useTogether.setState(p);
const log = (m: string) => put({ log: [m, ...st().log].slice(0, 40) });

let ws: WebSocket | null = null;
let ping: ReturnType<typeof setInterval> | null = null;
let seq = 0;
let sessionToken = '';
/** True from create/join until the user leaves: a dropped socket is reopened, not abandoned. */
let wantRoom = false;
let retries = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
/** When the server last sent anything (pongs included). A socket iOS froze in the background can
 *  still say OPEN while nothing arrives, so silence is what tells us it is dead. */
let lastRx = 0;
const PING_MS = 10_000;
const STALE_MS = 25_000;
type Handler = (msg: { type: string; payload: Record<string, any> }) => void;
let onRemote: Handler | null = null;

export const isHost = () => !!st().userId && st().userId === st().hostId;
export const serverNow = () => Date.now() + st().offsetMs;
export const setRemoteHandler = (h: Handler | null) => { onRemote = h; };

export const toTrackInfo = (t: Track) => ({ id: t.id, title: t.title, artist: t.artists.map((a) => a.name).join(', '), album: t.album?.name ?? '', duration: Math.round((t.duration ?? 0) * 1000), thumbnail: t.thumb });
export const fromTrackInfo = (i: any): Track => ({ id: i.id, title: i.title, artists: i.artist ? [{ name: i.artist }] : [], album: i.album ? { name: i.album } : undefined, duration: (i.duration ?? 0) / 1000, thumb: i.thumbnail ?? '' });

export function send(type: string, payload: Record<string, any> = {}) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(frame(type, payload));
}

function connect(first: () => void) {
  disconnect();
  wantRoom = true;
  retries = 0;
  put({ status: 'connecting', error: undefined, members: [], requests: [], suggestions: [], reconnecting: false });
  open(first);
}

function open(first: () => void) {
  const s = settings();
  const sock = new WebSocket(s.togetherServer || 'wss://metroserverx.meowery.eu/ws');
  ws = sock;
  sock.binaryType = 'arraybuffer';
  sock.onopen = () => {
    if (ws !== sock) return;
    send('client_capabilities', { supportsProtobuf: true, supportsCompression: true, clientVersion: 'simp-ios/1.0' });
    first();
    lastRx = Date.now();
    if (ping) clearInterval(ping);
    ping = setInterval(() => {
      if (ws !== sock) return;
      if (Date.now() - lastRx > STALE_MS) return resume(); // nothing heard for too long: the socket is dead
      send('ping', { clientTime: Date.now(), sequence: ++seq });
    }, PING_MS);
    send('ping', { clientTime: Date.now(), sequence: ++seq });
  };
  sock.onmessage = (e) => {
    if (ws !== sock) return;
    lastRx = Date.now();
    try { handle(unframe(e.data as ArrayBuffer)); } catch { /* malformed frame */ }
  };
  sock.onerror = () => {
    if (ws !== sock) return;
    if (st().status !== 'in_room') put({ status: 'error', error: 'Could not reach the Listen Together server' });
  };
  sock.onclose = () => {
    if (ws !== sock) return;
    if (ping) clearInterval(ping);
    ping = null;
    ws = null;
    if (wantRoom && st().status === 'in_room' && sessionToken) scheduleReconnect();
  };
}

/** Reopens the socket and resumes the session (same room, same role), backing off up to 30 s. */
function scheduleReconnect() {
  if (retryTimer) return;
  if (retries >= 12) {
    wantRoom = false;
    put({ status: 'error', error: 'Lost the connection to the room', reconnecting: false });
    return;
  }
  put({ reconnecting: true });
  const delay = Math.min(30_000, 1000 * 2 ** retries);
  retries++;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (!wantRoom) return;
    open(() => send('reconnect', { sessionToken }));
  }, delay);
}

/** Drops the current socket and resumes the session on a new one right away. The server then
 *  sends the room as it is now (who is in it) and, to the host, every join request still waiting. */
function resume() {
  if (!wantRoom || st().status !== 'in_room' || !sessionToken) return;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  retries = 0;
  if (ping) clearInterval(ping);
  ping = null;
  const old = ws;
  ws = null;
  old?.close();
  put({ reconnecting: true });
  open(() => send('reconnect', { sessionToken }));
}

// Coming back to the app: iOS closes or freezes sockets in the background, and a frozen one still
// looks open. Resume unless the server was heard from moments ago.
AppState.addEventListener('change', (a) => {
  if (a !== 'active' || !wantRoom || st().status !== 'in_room') return;
  if (ws && ws.readyState === WebSocket.OPEN && Date.now() - lastRx < 8_000) {
    send('ping', { clientTime: Date.now(), sequence: ++seq });
    return;
  }
  resume();
});

function handle(m: { type: string; payload: Record<string, any> }) {
  const p = m.payload;
  switch (m.type) {
    case 'pong': {
      const now = Date.now();
      const rtt = now - p.clientTime;
      const offset = (p.serverReceiveTime + p.serverSendTime) / 2 - (p.clientTime + rtt / 2);
      put({ offsetMs: Math.round(st().offsetMs ? st().offsetMs * 0.7 + offset * 0.3 : offset) });
      return;
    }
    case 'room_created':
      sessionToken = p.sessionToken;
      retries = 0;
      put({ status: 'in_room', roomCode: p.roomCode, userId: p.userId, hostId: p.userId, members: [{ userId: p.userId, username: settings().togetherName || 'Me', isHost: true, isConnected: true }] });
      log(`Room ${p.roomCode} created`);
      break;
    case 'join_approved':
    case 'reconnected': {
      const back = m.type === 'reconnected';
      sessionToken = p.sessionToken ?? sessionToken;
      retries = 0;
      const members: Member[] = p.state?.users ?? [];
      // The server re-sends every join request still waiting, so start that list over.
      put({ status: 'in_room', reconnecting: false, error: undefined, roomCode: p.roomCode ?? p.state?.roomCode, userId: p.userId, hostId: p.state?.hostId ?? (p.isHost ? p.userId : st().hostId), members: members.length ? members : st().members, requests: [] });
      log(back ? 'Reconnected' : 'Joined room');
      break;
    }
    case 'join_rejected':
      wantRoom = false;
      put({ status: 'error', error: p.reason || 'The host declined' });
      return;
    case 'join_request':
      put({ requests: [...st().requests.filter((r) => r.userId !== p.userId), { userId: p.userId, username: p.username }] });
      log(`${p.username} wants to join`);
      return;
    case 'user_joined':
    case 'user_reconnected':
      put({
        members: [...st().members.filter((x) => x.userId !== p.userId), { userId: p.userId, username: p.username, isConnected: true }],
        requests: st().requests.filter((r) => r.userId !== p.userId),
      });
      log(`${p.username} ${m.type === 'user_joined' ? 'joined' : 'is back'}`);
      break; // the host re-sends what is playing for the newcomer
    case 'user_left':
    case 'user_disconnected':
      put({ members: st().members.filter((x) => x.userId !== p.userId) });
      log(`${p.username} left`);
      return;
    case 'host_changed':
      put({ hostId: p.newHostId, members: st().members.map((x) => ({ ...x, isHost: x.userId === p.newHostId })) });
      log(`${p.newHostName || 'Someone'} is now the host`);
      break;
    case 'kicked':
      wantRoom = false;
      put({ status: 'error', error: p.reason || 'Removed from the room' });
      disconnect(false);
      return;
    case 'suggestion_received':
      put({ suggestions: [...st().suggestions, { id: p.suggestionId, from: p.fromUsername, track: fromTrackInfo(p.trackInfo ?? {}) }] });
      return;
    case 'error': {
      const msg = p.message || p.code || 'Something went wrong';
      // A wrong code (or an expired session while reconnecting) ends the attempt instead of waiting forever.
      if (st().status !== 'in_room' || st().reconnecting) {
        wantRoom = false;
        disconnect(false);
        put({ status: 'error', error: msg, reconnecting: false });
      } else put({ error: msg });
      return;
    }
  }
  onRemote?.(m);
}

export const createRoom = () => connect(() => send('create_room', { username: settings().togetherName || 'Listener' }));
export const joinRoom = (code: string) => {
  connect(() => send('join_room', { roomCode: code.trim().toUpperCase(), username: settings().togetherName || 'Listener' }));
  put({ status: 'waiting' });
};
export const approve = (userId: string) => { send('approve_join', { userId }); put({ requests: st().requests.filter((r) => r.userId !== userId) }); };
export const reject = (userId: string) => { send('reject_join', { userId, reason: 'Declined' }); put({ requests: st().requests.filter((r) => r.userId !== userId) }); };
export const suggest = (t: Track) => send('suggest_track', { trackInfo: toTrackInfo(t) });
export const approveSuggestion = (id: string) => { send('approve_suggestion', { suggestionId: id }); put({ suggestions: st().suggestions.filter((x) => x.id !== id) }); };
export const rejectSuggestion = (id: string) => { send('reject_suggestion', { suggestionId: id }); put({ suggestions: st().suggestions.filter((x) => x.id !== id) }); };
export const kick = (userId: string) => send('kick_user', { userId, reason: 'Removed by host' });
export const transferHost = (userId: string) => send('transfer_host', { newHostId: userId });

export function disconnect(sendLeave = true) {
  if (sendLeave) {
    send('leave_room');
    wantRoom = false;
  }
  if (ping) clearInterval(ping);
  ping = null;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  const sock = ws;
  ws = null;
  sock?.close();
  if (sendLeave) {
    sessionToken = '';
    put({ status: 'idle', roomCode: undefined, members: [], requests: [], suggestions: [], reconnecting: false, error: undefined });
  }
}

export const roomLink = (code: string) => `kokilamusic://listen-together?code=${code}`;
