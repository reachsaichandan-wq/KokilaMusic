import { publishPlaylist } from '../hls-host';

// Some videos come back from the iOS client without an HLS manifest, only separate video and
// audio files (fragmented MP4). Each file starts with an index (`sidx`) that lists its fragments,
// so a VOD playlist of byte ranges into the file gives the player real, switchable qualities.

export interface AdaptiveTrack {
  url: string;
  mime: string;
  bitrate: number;
  width?: number;
  height?: number;
  fps?: number;
  init: { start: number; end: number };
  index: { start: number; end: number };
}

export interface AdaptiveSet {
  video: AdaptiveTrack[];
  audio: AdaptiveTrack;
}

const codecs = (mime: string) => /codecs="([^"]+)"/.exec(mime)?.[1] ?? '';

/** Picks the streams both iOS and Android decode in hardware: H.264 video and AAC audio. */
export function pickAdaptive(formats: any[]): AdaptiveSet | null {
  const usable = (f: any) => f?.url && f.init_range && f.index_range && !f.is_drc;
  const track = (f: any): AdaptiveTrack => ({
    url: f.url,
    mime: f.mime_type,
    bitrate: f.bitrate ?? f.average_bitrate ?? 0,
    width: f.width,
    height: f.height,
    fps: f.fps,
    init: { start: Number(f.init_range.start), end: Number(f.init_range.end) },
    index: { start: Number(f.index_range.start), end: Number(f.index_range.end) },
  });
  const byHeight = new Map<number, any>();
  for (const f of formats) {
    if (!usable(f) || !f.has_video || !/^video\/mp4/.test(f.mime_type) || !/avc1/.test(f.mime_type)) continue;
    const prev = byHeight.get(f.height);
    if (!prev || (f.bitrate ?? 0) > (prev.bitrate ?? 0)) byHeight.set(f.height, f);
  }
  const audio = formats
    .filter((f) => usable(f) && f.has_audio && !f.has_video && /^audio\/mp4/.test(f.mime_type) && /mp4a/.test(f.mime_type))
    .filter((f) => !f.audio_track || f.audio_track.audio_is_default)
    .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0))[0];
  if (!byHeight.size || !audio) return null;
  return { video: [...byHeight.values()].sort((a, b) => b.height - a.height).map(track), audio: track(audio) };
}

/** Fragment sizes and durations from a `sidx` box. */
async function fragments(t: AdaptiveTrack) {
  const r = await fetch(t.url, { headers: { Range: `bytes=${t.index.start}-${t.index.end}` }, credentials: 'omit' });
  if (!r.ok) throw new Error(`index HTTP ${r.status}`);
  const dv = new DataView(await r.arrayBuffer());
  const type = String.fromCharCode(dv.getUint8(4), dv.getUint8(5), dv.getUint8(6), dv.getUint8(7));
  if (type !== 'sidx') throw new Error(`no index (${type})`);
  const version = dv.getUint8(8);
  let p = 16;
  const timescale = dv.getUint32(p);
  p += 4;
  let first: number;
  if (version === 0) {
    first = dv.getUint32(p + 4);
    p += 8;
  } else {
    first = Number(dv.getBigUint64(p + 8));
    p += 16;
  }
  p += 2;
  const count = dv.getUint16(p);
  p += 2;
  const out: { offset: number; size: number; dur: number }[] = [];
  let offset = t.index.end + 1 + first;
  for (let i = 0; i < count; i++) {
    const size = dv.getUint32(p) & 0x7fffffff;
    out.push({ offset, size, dur: dv.getUint32(p + 4) / timescale });
    offset += size;
    p += 12;
  }
  if (!out.length) throw new Error('empty index');
  return out;
}

async function mediaPlaylist(folder: string, name: string, t: AdaptiveTrack): Promise<string> {
  const segs = await fragments(t);
  const lines = [
    '#EXTM3U',
    '#EXT-X-VERSION:7',
    `#EXT-X-TARGETDURATION:${Math.ceil(Math.max(...segs.map((s) => s.dur)))}`,
    '#EXT-X-MEDIA-SEQUENCE:0',
    '#EXT-X-PLAYLIST-TYPE:VOD',
    '#EXT-X-INDEPENDENT-SEGMENTS',
    `#EXT-X-MAP:URI="${t.url}",BYTERANGE="${t.init.end - t.init.start + 1}@${t.init.start}"`,
  ];
  for (const s of segs) lines.push(`#EXTINF:${s.dur.toFixed(3)},`, `#EXT-X-BYTERANGE:${s.size}@${s.offset}`, t.url);
  lines.push('#EXT-X-ENDLIST', '');
  return publishPlaylist(folder, name, lines.join('\n'));
}

/** Writes a local HLS master (one rendition per height plus one audio group) and returns its URI. */
export async function buildAdaptiveHls(videoId: string, set: AdaptiveSet): Promise<string> {
  const folder = videoId;
  const audioUri = await mediaPlaylist(folder, 'audio.m3u8', set.audio);
  const results = await Promise.allSettled(set.video.map((v) => mediaPlaylist(folder, `v${v.height}.m3u8`, v)));
  const head = [
    '#EXTM3U',
    '#EXT-X-VERSION:7',
    '#EXT-X-INDEPENDENT-SEGMENTS',
    `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="Default",DEFAULT=YES,AUTOSELECT=YES,URI="${audioUri}"`,
  ];
  const variants: string[] = [];
  results.forEach((r, i) => {
    if (r.status !== 'fulfilled') {
      console.warn(`[video] ${set.video[i].height}p index failed:`, r.reason instanceof Error ? r.reason.message : r.reason);
      return;
    }
    const v = set.video[i];
    variants.push(
      `#EXT-X-STREAM-INF:BANDWIDTH=${Math.round((v.bitrate + set.audio.bitrate) * 1.1)},AVERAGE-BANDWIDTH=${v.bitrate + set.audio.bitrate},CODECS="${codecs(v.mime)},${codecs(set.audio.mime)}",RESOLUTION=${v.width}x${v.height}${v.fps ? `,FRAME-RATE=${v.fps}` : ''},AUDIO="aud"`,
      r.value,
    );
  });
  if (!variants.length) throw new Error('no video index');
  return publishPlaylist(folder, 'master.m3u8', [...head, ...variants, ''].join('\n'));
}
