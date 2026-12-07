import { md5 } from './hash';
import { settings } from './settings';
import type { Track } from './types';

// ── SponsorBlock (sponsor.ajay.app, public, no account) ───────────────────

export interface Segment { start: number; end: number; category: string }

const sbCache = new Map<string, Segment[]>();

export async function sponsorSegments(videoId: string): Promise<Segment[]> {
  const s = settings();
  if (!s.sponsorBlock || !s.sponsorCategories.length) return [];
  if (sbCache.has(videoId)) return sbCache.get(videoId)!;
  try {
    const q = new URLSearchParams({ videoID: videoId, categories: JSON.stringify(s.sponsorCategories) });
    const r = await fetch(`https://sponsor.ajay.app/api/skipSegments?${q}`);
    const segs: Segment[] = r.ok ? (await r.json()).map((x: any) => ({ start: x.segment[0], end: x.segment[1], category: x.category })) : [];
    sbCache.set(videoId, segs);
    return segs;
  } catch {
    return [];
  }
}

// ── Return YouTube Dislike (opt-in) ───────────────────────────────────────

export async function votes(videoId: string): Promise<{ likes: number; dislikes: number } | null> {
  if (!settings().dislikes) return null;
  try {
    const r = await fetch(`https://returnyoutubedislikeapi.com/Votes?videoId=${videoId}`);
    if (!r.ok) return null;
    const j = await r.json();
    return { likes: j.likes, dislikes: j.dislikes };
  } catch {
    return null;
  }
}

// ── Last.fm (user supplies their own API key + secret) ────────────────────

const LASTFM = 'https://ws.audioscrobbler.com/2.0/';

function signed(params: Record<string, string>): URLSearchParams {
  const s = settings();
  const all: Record<string, string> = { ...params, api_key: s.lastfmKey };
  const sig = md5(Object.keys(all).sort().map((k) => k + all[k]).join('') + s.lastfmSecret);
  return new URLSearchParams({ ...all, api_sig: sig, format: 'json' });
}

export const lastfmAuthUrl = (token: string) => `https://www.last.fm/api/auth/?api_key=${settings().lastfmKey}&token=${token}`;

export async function lastfmGetToken(): Promise<string> {
  const r = await fetch(`${LASTFM}?${signed({ method: 'auth.getToken' })}`);
  const j = await r.json();
  if (!j.token) throw new Error(j.message ?? 'Could not get a Last.fm token');
  return j.token;
}

export async function lastfmGetSession(token: string): Promise<{ key: string; name: string }> {
  const r = await fetch(`${LASTFM}?${signed({ method: 'auth.getSession', token })}`);
  const j = await r.json();
  if (!j.session) throw new Error(j.message ?? 'Last.fm did not approve the session');
  return { key: j.session.key, name: j.session.name };
}

async function lastfmPost(params: Record<string, string>) {
  const s = settings();
  if (!s.lastfmKey || !s.lastfmSecret || !s.lastfmSession) return;
  await fetch(LASTFM, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: signed({ ...params, sk: s.lastfmSession }).toString() }).catch(() => {});
}

export const lastfmNowPlaying = (t: Track) =>
  settings().lastfmNowPlaying &&
  lastfmPost({ method: 'track.updateNowPlaying', track: t.title, artist: t.artists[0]?.name ?? '', ...(t.album?.name ? { album: t.album.name } : {}), ...(t.duration ? { duration: String(Math.round(t.duration)) } : {}) });

export const lastfmScrobble = (t: Track, startedAt: number) =>
  settings().lastfmScrobble &&
  lastfmPost({ method: 'track.scrobble', track: t.title, artist: t.artists[0]?.name ?? '', timestamp: String(Math.floor(startedAt / 1000)), ...(t.album?.name ? { album: t.album.name } : {}) });

