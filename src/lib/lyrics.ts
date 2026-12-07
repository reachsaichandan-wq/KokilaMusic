import { cachedLyrics, cacheLyrics } from './db';
import { settings, type LyricsSource } from './settings';
import { artistNames, type Track } from './types';
import { ytLyrics } from './yt/client';

export interface LyricLine {
  time: number; // seconds; -1 for unsynced
  text: string;
}

export interface Lyrics {
  source: LyricsSource | 'cache';
  synced: boolean;
  lines: LyricLine[];
}

/** Parses LRC ("[mm:ss.xx] text"). Lines without a timestamp make the result unsynced. */
export function parseLrc(body: string): LyricLine[] {
  const out: LyricLine[] = [];
  for (const raw of body.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    const text = raw.replace(/\[[^\]]*\]/g, '').trim();
    if (!stamps.length) {
      if (text) out.push({ time: -1, text });
      continue;
    }
    for (const m of stamps) {
      const frac = m[3] ? Number(m[3].padEnd(3, '0')) / 1000 : 0;
      out.push({ time: Number(m[1]) * 60 + Number(m[2]) + frac, text });
    }
  }
  return out.some((l) => l.time >= 0) ? out.filter((l) => l.time >= 0).sort((a, b) => a.time - b.time) : out;
}

const cleanTitle = (t: string) => t.replace(/\s*[([].*?(official|lyric|video|audio|visualizer|remaster|mv).*?[)\]]/gi, '').trim();

async function fromLrclib(t: Track): Promise<string | null> {
  const q = new URLSearchParams({ track_name: cleanTitle(t.title), artist_name: t.artists[0]?.name ?? '' });
  if (t.album?.name) q.set('album_name', t.album.name);
  if (t.duration) q.set('duration', String(Math.round(t.duration)));
  const headers = { 'User-Agent': 'KokilaMusic (https://github.com/)' };
  let r = await fetch(`https://lrclib.net/api/get?${q}`, { headers });
  if (r.ok) {
    const j = await r.json();
    if (j.syncedLyrics || j.plainLyrics) return j.syncedLyrics || j.plainLyrics;
  }
  r = await fetch(`https://lrclib.net/api/search?${new URLSearchParams({ q: `${cleanTitle(t.title)} ${artistNames(t.artists)}` })}`, { headers });
  if (!r.ok) return null;
  const list: any[] = await r.json();
  const best = list.find((x) => x.syncedLyrics && (!t.duration || Math.abs(x.duration - t.duration) < 4)) ?? list.find((x) => x.syncedLyrics) ?? list[0];
  return best ? best.syncedLyrics || best.plainLyrics : null;
}

export async function getLyrics(t: Track, force = false): Promise<Lyrics | null> {
  if (!force) {
    const c = cachedLyrics(t.id);
    if (c) return { source: 'cache', synced: !!c.synced, lines: parseLrc(c.body) };
  }
  for (const src of settings().lyricsSources) {
    try {
      const body = src === 'lrclib' ? await fromLrclib(t) : await ytLyrics(t.id);
      if (!body) continue;
      const lines = parseLrc(body);
      if (!lines.length) continue;
      const synced = lines[0].time >= 0;
      cacheLyrics(t.id, src, synced, body);
      return { source: src, synced, lines };
    } catch {
      // try next source
    }
  }
  return null;
}

export function activeLine(lines: LyricLine[], time: number, offsetMs = 0): number {
  const t = time + offsetMs / 1000;
  let lo = 0, hi = lines.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}
