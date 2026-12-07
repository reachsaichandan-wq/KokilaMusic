import { File } from 'expo-file-system';
import { create } from 'zustand';

import { publishPlaylist } from './hls-host';

/** The open video, if any. `mini` collapses it into the bar above the tab bar. */
export interface VideoState {
  id?: string;
  title?: string;
  author?: string;
  thumb?: string;
  mini: boolean;
}

export const useVideo = create<VideoState & { playing: boolean; loading: boolean }>(() => ({ mini: false, playing: false, loading: false }));

/** Set by the open watch page so mini players elsewhere (the iOS tab-bar accessory) can drive it. */
export const videoControl = { toggle: () => {}, expand: () => setVideoMini(false) };

export const openVideoById = (v: { id: string; title?: string; author?: string; thumb?: string }) =>
  useVideo.setState({ id: v.id, title: v.title ?? '', author: v.author ?? '', thumb: v.thumb ?? '', mini: false });
export const closeVideo = () => useVideo.setState({ id: undefined, title: undefined, author: undefined, thumb: undefined, mini: false, playing: false, loading: false });
export const setVideoMini = (mini: boolean) => useVideo.setState({ mini });

// ── HLS qualities ────────────────────────────────────────────────────────
// YouTube's master playlist keeps audio (and captions) in separate EXT-X-MEDIA groups, and the
// player only reports the rendition it is playing. Reading the master ourselves lists every
// quality; a copy of it that keeps only one resolution forces that quality.

export interface Hls {
  master: string;
  /** Everything except the variant entries: version tags, audio and caption groups. */
  head: string[];
  variants: { height: number; bandwidth: number; lines: [string, string] }[];
}

const LADDER = [144, 240, 360, 480, 720, 1080, 1440, 2160, 4320];

/** The quality name YouTube uses: 1920x800 (cinema crop) is 1080p, 1080x1920 (Shorts) is 1080p. */
export function qualityOf(width: number, height: number): number {
  const p = Math.max(Math.min(width, height), Math.round((Math.max(width, height) * 9) / 16));
  return LADDER.reduce((best, q) => (Math.abs(q - p) < Math.abs(best - p) ? q : best), LADDER[0]);
}

export function parseMaster(master: string, text: string): Hls | null {
  const lines = text.split(/\r?\n/);
  if (!lines[0]?.startsWith('#EXTM3U')) return null;
  const head: string[] = [];
  const variants: Hls['variants'] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.startsWith('#EXT-X-STREAM-INF')) {
      const uri = lines[i + 1] ?? '';
      i++;
      const res = /RESOLUTION=(\d+)x(\d+)/.exec(l);
      const height = res ? qualityOf(Number(res[1]), Number(res[2])) : 0;
      const bandwidth = Number(/BANDWIDTH=(\d+)/.exec(l)?.[1] ?? 0);
      if (height && uri && !uri.startsWith('#')) variants.push({ height, bandwidth, lines: [l, uri] });
    } else if (l.startsWith('#EXT-X-I-FRAME-STREAM-INF')) {
      continue; // trick-play only
    } else if (l) {
      head.push(l);
    }
  }
  return variants.length ? { master, head, variants } : null;
}

/** Distinct heights, highest first. */
export const qualities = (h: Hls) => [...new Set(h.variants.map((v) => v.height))].sort((a, b) => b - a);

export async function loadHls(master: string): Promise<Hls | null> {
  try {
    if (master.startsWith('file:')) return parseMaster(master, await new File(master).text());
    const r = await fetch(master, { credentials: 'omit' });
    if (!r.ok) {
      console.warn(`[video] HLS manifest HTTP ${r.status}`);
      return null;
    }
    return parseMaster(master, await r.text());
  } catch (e) {
    console.warn('[video] HLS manifest failed:', e instanceof Error ? e.message : e);
    return null;
  }
}

/** A master playlist with only the given height (all its codecs), audio and captions intact. */
export function pinnedPlaylist(h: Hls, videoId: string, height: number): Promise<string> {
  const keep = h.variants.filter((v) => v.height === height).flatMap((v) => v.lines);
  return publishPlaylist(`pin-${videoId}`, `${height}.m3u8`, [...h.head, ...keep, ''].join('\n'));
}
