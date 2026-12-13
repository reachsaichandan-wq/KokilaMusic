import './polyfills';

import { Innertube, Log, Parser, Platform, YTMusic } from 'youtubei.js/react-native';

import { sha1 } from '../hash';
import type { Item, Page, Shelf, Track } from '../types';
import { evaluateInSandbox } from './evaluator';
import { bestThumb, toItem, toItems, toShelves, toTrack, txt } from './normalize';
import { canHostHls } from '../hls-host';
import { buildAdaptiveHls, pickAdaptive } from './adaptive-hls';

import { tr } from '@/lib/i18n';
/** Same shape as youtubei.js's ICache. */
interface ICache { cache_dir: string; get(key: string): Promise<ArrayBuffer | undefined>; set(key: string, value: ArrayBuffer): Promise<void>; remove(key: string): Promise<void> }

Log.setLevel(Log.Level.NONE);

Platform.shim.sha1Hash = async (s: string) => sha1(s);
Platform.shim.eval = async (data: { output: string }, env: Record<string, string | undefined>) => {
  const props: string[] = [];
  if (env.n) props.push(`n: exportedVars.nFunction(${JSON.stringify(env.n)})`);
  if (env.sig) props.push(`sig: exportedVars.sigFunction(${JSON.stringify(env.sig)})`);
  return evaluateInSandbox(`${data.output}\nreturn { ${props.join(', ')} };`);
};

export interface ClientConfig {
  cookie?: string;
  lang?: string;
  location?: string;
}

let current: Promise<Innertube> | null = null;
let config: ClientConfig = {};
let cache: ICache | undefined;

/** Changes only the given fields; the session cookie survives a language or location change. */
export function configureClient(next: ClientConfig) {
  config = { ...config, ...next };
  current = null;
  version++;
}
/** Bumped whenever the account or region changes, so screens can refetch. */
export let version = 0;

/** Disk cache for the session and YouTube's player script (set by the app; Node tests skip it). */
export function setYtCache(c: ICache) {
  cache = c;
}

const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36';
const cookieValue = (c: string, k: string) => c.split(/;\s*/).find((p) => p.startsWith(`${k}=`))?.slice(k.length + 1);

/**
 * youtubei.js signs cookie requests for www.youtube.com and, outside Node, sends no Origin.
 * YouTube Music then serves the signed-out feed. Sign for the origin the request
 * goes to (music.youtube.com) and send it as Origin / X-Origin, with a desktop browser agent.
 */
const ytFetch = async (input: any, init?: any): Promise<Response> => {
  const url: string = typeof input === 'string' ? input : input?.url ?? String(input);
  const headers = new Headers(init?.headers ?? input?.headers);
  if (/^https:\/\/([a-z0-9-]+\.)?youtube\.com\//.test(url)) {
    if (!headers.has('User-Agent')) headers.set('User-Agent', DESKTOP_UA);
    const sid = config.cookie && (cookieValue(config.cookie, 'SAPISID') ?? cookieValue(config.cookie, '__Secure-3PAPISID'));
    if (sid && headers.get('Authorization')?.startsWith('SAPISIDHASH')) {
      const origin = new URL(url).origin;
      const ts = Math.floor(Date.now() / 1000);
      headers.set('Authorization', `SAPISIDHASH ${ts}_${sha1(`${ts} ${sid} ${origin}`)}`);
      headers.set('Origin', origin);
      headers.set('X-Origin', origin);
      headers.set('Referer', `${origin}/`);
    }
  }
  // iOS: with cookie handling on (React Native's default), NSURLSession replaces our Cookie header
  // with the system cookie jar, which never holds the WebView sign-in. Every request then goes out
  // signed out. 'omit' turns that off so the session cookie youtubei.js sets is what YouTube gets.
  return fetch(input, { ...init, headers, credentials: config.cookie ? 'omit' : init?.credentials });
};

export function yt(): Promise<Innertube> {
  if (!current) {
    const signedIn = !!config.cookie;
    current = Innertube.create({
      cookie: config.cookie || undefined,
      lang: config.lang || 'en',
      location: config.location || 'US',
      retrieve_player: true,
      // Signed in, the real visitor id from YouTube keeps the account's feed consistent.
      generate_session_locally: !signedIn,
      fetch: ytFetch as any,
      cache,
      enable_session_cache: !!cache,
    }).catch((e) => {
      current = null;
      throw e;
    });
  }
  return current;
}

export const isSignedIn = () => !!config.cookie;

/**
 * A client without the account, for public stream manifests: the IOS client refuses web session
 * cookies, which would leave a signed-in user with the 360p fallback instead of HD.
 */
// No cookies at all: iOS would otherwise attach whatever youtube.com cookies the system jar holds
// (the sign-in WebView shares it), and the IOS client rejects a request carrying web cookies.
const anonFetch = (input: any, init?: any) => fetch(input, { ...init, credentials: 'omit' });
let anon: Promise<Innertube> | null = null;
let anonFor = '';
function ytAnon(): Promise<Innertube> {
  const key = `${config.lang}|${config.location}`;
  if (!anon || anonFor !== key) {
    anonFor = key;
    // A visitor id issued by YouTube itself: a locally made-up one gets "Sign in to confirm you're
    // not a bot" (LOGIN_REQUIRED) from the visionOS client for most songs. Local only as a last resort.
    const opts = { lang: config.lang || 'en', location: config.location || 'US', retrieve_player: false, fetch: anonFetch as any };
    anon = Innertube.create({ ...opts, generate_session_locally: false })
      .catch((e) => {
        console.warn('[yt] anonymous session from YouTube failed, using a local one:', e instanceof Error ? e.message : e);
        return Innertube.create({ ...opts, generate_session_locally: true });
      })
      .catch((e) => {
        anon = null;
        throw e;
      });
  }
  return anon;
}

// ── Home ──────────────────────────────────────────────────────────────────

export interface HomeData {
  chips: { title: string; params?: string }[];
  shelves: Shelf[];
  next?: () => Promise<HomeData>;
}

const homeFrom = (feed: any, extras?: () => Promise<HomeData>): HomeData => ({
  chips: (feed.header?.chips ?? []).map((c: any) => ({ title: txt(c.text), params: c.endpoint?.payload?.params })),
  shelves: toShelves(feed.sections),
  next: feed.has_continuation
    ? async () => {
        try {
          return homeFrom(await feed.getContinuation(), extras);
        } catch {
          // Signed-out feeds often end early; fall back to the explore shelves.
          return extras ? extras() : { chips: [], shelves: [] };
        }
      }
    : extras,
});

/** Shelves a signed-out home feed lacks: new releases, charts, moods. Loaded once at the end. */
const homeExtras = async (): Promise<HomeData> => {
  const [ex, ch] = await Promise.all([explore().catch(() => ({ shelves: [] as Shelf[] })), charts().catch(() => [] as Shelf[])]);
  const shelves = [...ex.shelves, ...ch].filter((s) => s.items.length && !/^moods/i.test(s.title));
  return { chips: [], shelves };
};

/** Quick picks: radio from a seed song (your last play, or the top trending song). */
export async function quickPicks(seedId?: string): Promise<Shelf | null> {
  const seeds: string[] = seedId ? [seedId] : [];
  if (!seeds.length) {
    const ex = await explore().catch(() => ({ shelves: [] as Shelf[] }));
    const music = ex.shelves.filter((s) => !/episode|podcast/i.test(s.title));
    const trending = music.filter((s) => /trend/i.test(s.title));
    for (const s of [...trending, ...music]) for (const i of s.items) if ((i.kind === 'song' || i.kind === 'video') && seeds.length < 3) seeds.push(i.id);
  }
  const c = await yt();
  for (const seed of seeds) {
    try {
      const up: any = await c.music.getUpNext(seed, true);
      const items = toItems(up?.contents ?? []).filter((i) => i.kind === 'song' || i.kind === 'video').slice(0, 20);
      if (items.length >= 4) return { title: tr('Quick picks'), subtitle: tr('Let’s start with a radio'), items, layout: 'list' };
    } catch { /* try the next seed */ }
  }
  return null;
}

export async function home(chip?: string): Promise<HomeData> {
  const c = await yt();
  let feed: any = await c.music.getHomeFeed();
  if (chip) {
    feed = await feed.applyFilter(chip);
    return homeFrom(feed);
  }
  return homeFrom(feed, homeExtras);
}

// ── Search ────────────────────────────────────────────────────────────────

export type SearchFilter = 'all' | 'song' | 'video' | 'album' | 'artist' | 'playlist' | 'community_playlist' | 'podcast';

export async function search(query: string, filter: SearchFilter = 'all'): Promise<{ top?: Item; items: Item[]; more?: () => Promise<Item[]> }> {
  const c = await yt();
  const res: any = await c.music.search(query, filter === 'all' ? {} : { type: filter as any });
  const items: Item[] = [];
  let top: Item | undefined;
  for (const sec of res.contents ?? []) {
    if (sec.type === 'MusicCardShelf') {
      top = toItem(sec) ?? undefined;
      items.push(...toItems(sec.contents));
    } else items.push(...toItems(sec.contents));
  }
  const shelf = res.contents?.find((s: any) => s.type === 'MusicShelf');
  return {
    top,
    items,
    more: shelf?.continuation ? async () => toItems((await res.getContinuation()).contents?.contents) : undefined,
  };
}

export async function suggestions(input: string): Promise<{ queries: string[]; items: Item[] }> {
  if (!input.trim()) return { queries: [], items: [] };
  const c = await yt();
  const sections: any[] = await c.music.getSearchSuggestions(input);
  const queries: string[] = [];
  const items: Item[] = [];
  for (const s of sections) {
    for (const x of s.contents ?? []) {
      if (x.type === 'SearchSuggestion' || x.type === 'HistorySuggestion') queries.push(txt(x.suggestion));
      else {
        const it = toItem(x);
        if (it) items.push(it);
      }
    }
  }
  return { queries, items };
}

// ── Pages ─────────────────────────────────────────────────────────────────

export async function artist(id: string): Promise<Page & { subscribers?: string; radioId?: string; shuffleId?: string }> {
  const c = await yt();
  const a: any = await c.music.getArtist(id);
  const h = a.header ?? {};
  const shelves = toShelves(a.sections);
  const songs = shelves.find((s) => s.layout === 'list');
  return {
    title: txt(h.title),
    description: txt(h.description) || undefined,
    thumb: bestThumb(h),
    subtitle: txt(h.subscription_button?.subscriber_count) || txt(h.subtitle) || undefined,
    subscribers: txt(h.subscription_button?.subscriber_count) || txt(h.subscription_button?.subscriber_count_text) || undefined,
    tracks: (songs?.items ?? []).map((i) => toTrack(i)),
    shelves: shelves.filter((s) => s !== songs),
    meta: { songsBrowseId: songs?.browseId, songsParams: songs?.params },
    radioId: (h.start_radio_button ?? h.radio_button)?.endpoint?.payload?.playlistId,
    shuffleId: (h.play_button ?? h.shuffle_button)?.endpoint?.payload?.playlistId,
  };
}

export async function album(id: string): Promise<Page> {
  const c = await yt();
  const a: any = await c.music.getAlbum(id);
  const h = a.header ?? {};
  const thumb = bestThumb(h);
  const artistRuns = (h.strapline_text_one?.runs ?? h.subtitle?.runs ?? []).filter((r: any) => r.endpoint?.payload?.browseId?.startsWith('UC'));
  const artists = artistRuns.map((r: any) => ({ name: r.text, id: r.endpoint.payload.browseId }));
  const title = txt(h.title);
  const playlistId = (a.url as string | undefined)?.split('list=')[1];
  return {
    title,
    subtitle: [artists.map((x: any) => x.name).join(', '), txt(h.subtitle)].filter(Boolean).join(' · '),
    description: txt(h.description?.description ?? h.description) || undefined,
    thumb,
    tracks: toItems(a.contents).map((i) => toTrack(i, artists, thumb, { id, name: title })),
    shelves: toShelves(a.sections),
    playlistId,
    meta: { info: txt(h.second_subtitle), artistId: artists[0]?.id, artist: artists[0]?.name },
  };
}

export async function playlist(id: string): Promise<Page & { more?: () => Promise<Track[]> }> {
  const c = await yt();
  const p: any = await c.music.getPlaylist(id.startsWith('VL') ? id.slice(2) : id);
  const h = p.header ?? {};
  const thumb = bestThumb(h);
  const contents: any[] = p.items ?? p.contents ?? [];
  let cursor = p;
  return {
    title: txt(h.title),
    subtitle: [txt(h.subtitle), txt(h.second_subtitle)].filter(Boolean).join(' · '),
    description: txt(h.description?.description ?? h.description) || undefined,
    thumb,
    tracks: toItems(contents).map((i) => toTrack(i, undefined, thumb)),
    shelves: [],
    playlistId: id.startsWith('VL') ? id.slice(2) : id,
    more: p.has_continuation
      ? async () => {
          cursor = await cursor.getContinuation();
          return toItems(cursor.items ?? cursor.contents).map((i) => toTrack(i));
        }
      : undefined,
  };
}

/** Radio / autoplay continuation for a track, like YouTube Music's Up Next. */
export async function upNext(videoId: string): Promise<{ tracks: Track[]; playlistId?: string }> {
  const c = await yt();
  const up: any = await c.music.getUpNext(videoId, true);
  return { tracks: toItems(up?.contents ?? []).map((i) => toTrack(i)), playlistId: up?.playlist_id };
}

// ── Queue mixes (YouTube Music's "All · Familiar · Discover · Popular · Deep cuts" chips) ──

export interface QueueChip {
  label: string;
  playlistId: string;
  params?: string;
  selected: boolean;
}

/** One row of a YouTube Music queue panel, with its music-video counterpart when it has one. */
function panelTrack(item: any): (Track & { counterpart?: string }) | null {
  const wrap = item?.playlistPanelVideoWrapperRenderer;
  const v = wrap?.primaryRenderer?.playlistPanelVideoRenderer ?? item?.playlistPanelVideoRenderer;
  if (!v?.videoId) return null;
  const runs: any[] = v.longBylineText?.runs ?? v.shortBylineText?.runs ?? [];
  const artists = runs
    .filter((r) => r.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('UC'))
    .map((r) => ({ id: r.navigationEndpoint.browseEndpoint.browseId as string, name: r.text as string }));
  const album = runs.find((r) => r.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('MPREb'));
  const len = txt(v.lengthText);
  const [mm, ss, hh] = len.split(':').reverse().map(Number);
  const duration = len ? (hh || 0) * 3600 + (ss || 0) * 60 + (mm || 0) : undefined;
  const type = v.navigationEndpoint?.watchEndpoint?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig?.musicVideoType;
  return {
    id: v.videoId,
    title: txt(v.title),
    artists: artists.length ? artists : [{ name: txt(runs[0]) }],
    album: album ? { id: album.navigationEndpoint.browseEndpoint.browseId, name: album.text } : undefined,
    duration,
    thumb: bestThumb(v.thumbnail),
    isVideo: type ? type !== 'MUSIC_VIDEO_TYPE_ATV' : undefined,
    counterpart: wrap?.counterpart?.[0]?.counterpartRenderer?.playlistPanelVideoRenderer?.videoId,
  };
}

async function nextPanel(body: Record<string, unknown>) {
  const c = await yt();
  const r: any = await c.actions.execute('/next', { ...body, isAudioOnly: true, client: 'YTMUSIC', parse: false });
  const q = r?.data?.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer?.watchNextTabbedResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.musicQueueRenderer;
  const chips: QueueChip[] = (q?.subHeaderChipCloud?.chipCloudRenderer?.chips ?? [])
    .map((x: any) => x.chipCloudChipRenderer)
    .map((x: any) => {
      const w = x?.navigationEndpoint?.queueUpdateCommand?.fetchContentsCommand?.watchEndpoint;
      return w?.playlistId ? { label: txt(x.text), playlistId: w.playlistId, params: w.params, selected: !!x.isSelected } : null;
    })
    .filter(Boolean);
  const tracks = ((q?.content?.playlistPanelRenderer?.contents ?? []) as any[]).map(panelTrack).filter((t): t is Track & { counterpart?: string } => !!t);
  return { chips, tracks };
}

/** The radio queue for a song with its mix chips. */
export const queueMixes = (videoId: string) => nextPanel({ videoId, playlistId: `RDAMVM${videoId}` });

/** The queue a mix chip stands for. */
export const chipQueue = (videoId: string, chip: QueueChip) => nextPanel({ videoId, playlistId: chip.playlistId, params: chip.params });

const videoForCache = new Map<string, string | null>();
const norm = (s: string) => s.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * The music video to show for a song (the Song/Video switch). A video is itself; a song uses
 * YouTube Music's counterpart, else the top video search result whose title matches.
 */
export async function videoFor(t: Track): Promise<string | null> {
  if (t.isVideo) return t.id;
  if (videoForCache.has(t.id)) return videoForCache.get(t.id) ?? null;
  let id: string | null = null;
  try {
    const { tracks } = await nextPanel({ videoId: t.id });
    id = tracks.find((x) => x.id === t.id)?.counterpart ?? null;
  } catch {}
  if (!id) {
    try {
      const artist = t.artists[0]?.name ?? '';
      const { items } = await search(`${t.title} ${artist}`, 'video');
      const want = norm(t.title).split(' ').filter((w) => w.length > 1);
      const hit = items.find((i) => i.kind === 'video' && want.every((w) => norm(i.title).includes(w)));
      id = hit?.id ?? null;
    } catch {}
  }
  videoForCache.set(t.id, id);
  return id;
}

export async function related(videoId: string): Promise<Shelf[]> {
  const c = await yt();
  const r: any = await c.music.getRelated(videoId);
  return toShelves(Array.isArray(r) ? r : r?.contents);
}

// ── Explore, moods, charts, new releases ──────────────────────────────────

async function browse(browseId: string, params?: string): Promise<any> {
  const c = await yt();
  const res: any = await c.actions.execute('/browse', { browseId, params, client: 'YTMUSIC', parse: true });
  return res;
}

const shelvesOfBrowse = (res: any): Shelf[] => {
  const tab = res.contents?.item?.()?.tabs?.[0] ?? res.contents?.tabs?.[0];
  const sections = tab?.content?.contents ?? res.contents?.contents ?? [];
  const out: Shelf[] = [];
  for (const s of sections) {
    if (s.type === 'Grid' || s.type === 'GridHeader') continue;
    const sh = toShelves([s]);
    out.push(...sh);
  }
  for (const s of sections) {
    if (s.type === 'Grid') {
      const items = toItems(s.items);
      if (items.length) out.push({ title: txt(s.header?.title), items, layout: items[0].kind === 'mood' ? 'chips' : 'carousel' });
    }
  }
  return out.filter((s) => s.title && s.items.length);
};

export async function explore(): Promise<{ shelves: Shelf[] }> {
  const c = await yt();
  const ex: any = await c.music.getExplore();
  return { shelves: toShelves(ex.sections) };
}

/** Moods & genres: groups of navigation buttons. */
export async function moodsAndGenres(): Promise<Shelf[]> {
  const res = await browse('FEmusic_moods_and_genres');
  return shelvesOfBrowse(res);
}

export async function moodPage(browseId: string, params?: string): Promise<{ title: string; shelves: Shelf[] }> {
  const res = await browse(browseId, params);
  return { title: txt(res.header?.title) || '', shelves: shelvesOfBrowse(res) };
}

export async function charts(): Promise<Shelf[]> {
  return shelvesOfBrowse(await browse('FEmusic_charts'));
}

export async function newReleases(): Promise<Shelf[]> {
  return shelvesOfBrowse(await browse('FEmusic_new_releases'));
}

export async function podcasts(): Promise<Shelf[]> {
  return shelvesOfBrowse(await browse('FEmusic_non_music_audio'));
}

export async function moreShelf(browseId: string, params?: string): Promise<Shelf[]> {
  return shelvesOfBrowse(await browse(browseId, params));
}

// ── Lyrics from YouTube Music (plain text) ────────────────────────────────

export async function ytLyrics(videoId: string): Promise<string | null> {
  try {
    const c = await yt();
    const l: any = await c.music.getLyrics(videoId);
    return txt(l?.description) || null;
  } catch {
    return null;
  }
}

// ── Account library (signed in only) ─────────────────────────────────────

export async function accountLibrary(kind: 'playlists' | 'songs' | 'albums' | 'artists' | 'liked'): Promise<Item[]> {
  if (!isSignedIn()) return [];
  const browseId =
    kind === 'playlists' ? 'FEmusic_liked_playlists'
    : kind === 'songs' ? 'FEmusic_liked_videos'
    : kind === 'albums' ? 'FEmusic_liked_albums'
    : kind === 'artists' ? 'FEmusic_library_corpus_track_artists'
    : 'VLLM';
  const res = await browse(browseId);
  return shelvesOfBrowse(res).flatMap((s) => s.items);
}

export async function accountInfo(): Promise<{ name: string; handle?: string; thumb?: string } | null> {
  if (!isSignedIn()) return null;
  try {
    const c = await yt();
    const info: any = await c.account.getInfo();
    const h = info.contents?.contents?.[0] ?? info.contents;
    return { name: txt(h?.account_name), handle: txt(h?.channel_handle), thumb: bestThumb(h?.account_photo ?? h) };
  } catch {
    return null;
  }
}

export async function rateSong(videoId: string, like: boolean) {
  if (!isSignedIn()) return;
  const c = await yt();
  await c.actions.execute(like ? '/like/like' : '/like/removelike', { target: { videoId }, client: 'YTMUSIC' });
}

// ── Streams ───────────────────────────────────────────────────────────────

export interface Stream {
  url: string;
  mime: string;
  bitrate: number;
  itag: number;
  /** Loudness relative to YouTube's reference, for volume normalisation. */
  loudnessDb?: number;
  expiresAt: number;
  contentLength?: number;
  /** An HLS media playlist (audio only), not a single file: playable, not downloadable. */
  hls?: boolean;
  /** How it was found, so a stream that won't play can rule its route out for the next songs. */
  route?: StreamRoute;
}

/** visionOS HLS with the signed-in account, visionOS HLS without it, or a plain file from other clients. */
export type StreamRoute = 'vision-account' | 'vision-anon' | 'file';

const streamCache = new Map<string, Stream>();

/** Routes whose streams didn't play recently, until when to skip them. */
const failedRoutes = new Map<StreamRoute, number>();
const ROUTE_PAUSE_MS = 30 * 60_000;
const routeOk = (r: StreamRoute) => (failedRoutes.get(r) ?? 0) < Date.now();

/**
 * The player got this stream but nothing played (YouTube answers, then refuses the media itself;
 * for example the account's session is flagged on this network). Skip its route for a while and
 * forget the cached stream, so the next try takes another route.
 */
export function streamFailed(videoId: string, s: Stream) {
  if (s.route) failedRoutes.set(s.route, Date.now() + ROUTE_PAUSE_MS);
  for (const key of [...streamCache.keys()]) if (key.startsWith(`${videoId}:`) && streamCache.get(key) === s) streamCache.delete(key);
  // Every route failed: start over rather than never playing again.
  if ((['vision-account', 'vision-anon', 'file'] as const).every((r) => !routeOk(r))) failedRoutes.clear();
}

/**
 * Audio as HLS from the visionOS client: YouTube still serves full
 * streams through these playlists while the plain audio-file URLs of the other clients stop after
 * the first few hundred KB (403). Picks the audio-only rendition from the master playlist.
 */
/** The last visionOS answer was YouTube's "confirm you're not a bot" wall. */
let lastBotWall = false;

async function visionAudioHls(c: Innertube, videoId: string, quality: 'high' | 'low'): Promise<Stream | null> {
  const info: any = await c.getInfo(videoId, { client: 'VISIONOS' as any });
  const master: string | undefined = info?.streaming_data?.hls_manifest_url;
  const ps = info?.playability_status;
  lastBotWall = !master && (ps?.status === 'LOGIN_REQUIRED' || /bot|sign in to confirm/i.test(`${ps?.reason ?? ''}`));
  if (!master) {
    console.warn(`[stream] visionOS gave no HLS for ${videoId}: ${info?.playability_status?.status ?? 'no status'} ${info?.playability_status?.reason ?? ''}`);
    return null;
  }
  const text = await (await fetch(master)).text();
  const audio = text
    .split('\n')
    .filter((l) => l.startsWith('#EXT-X-MEDIA') && /TYPE=AUDIO/.test(l))
    .map((l) => ({ uri: /URI="([^"]+)"/.exec(l)?.[1], group: /GROUP-ID="([^"]+)"/.exec(l)?.[1] ?? '', def: /DEFAULT=YES/.test(l) }))
    .filter((a): a is { uri: string; group: string; def: boolean } => !!a.uri);
  if (!audio.length) {
    console.warn(`[stream] visionOS HLS for ${videoId} has no audio-only rendition`);
    return null;
  }
  // Group ids carry the itag (e.g. 233 low, 234 high); prefer the original-language default track.
  const itagOf = (a: { group: string; uri: string }) => Number(/(\d{3})/.exec(a.group)?.[1] ?? /\/itag\/(\d+)/.exec(a.uri)?.[1] ?? 0);
  const ranked = audio.slice().sort((a, b) => Number(b.def) - Number(a.def) || (quality === 'high' ? itagOf(b) - itagOf(a) : itagOf(a) - itagOf(b)));
  const pick = ranked[0];
  const exp = Number(/\/expire\/(\d+)/.exec(master)?.[1] ?? 0) * 1000 || Date.now() + 5 * 3600_000;
  return {
    url: pick.uri,
    mime: 'application/x-mpegURL',
    bitrate: 0,
    itag: itagOf(pick),
    loudnessDb: info.player_config?.audio_config?.loudness_db,
    expiresAt: exp,
    hls: true,
  };
}

export async function resolveStream(videoId: string, quality: 'high' | 'low' = 'high', video = false, opts: { file?: boolean } = {}): Promise<Stream> {
  const key = `${videoId}:${quality}:${video ? 'v' : 'a'}${opts.file ? 'f' : ''}`;
  const hit = streamCache.get(key);
  if (hit && hit.expiresAt - Date.now() > 10 * 60_000 && (!hit.route || routeOk(hit.route))) return hit;
  const c = await yt();
  // For listening: the visionOS HLS audio first, without the account and then with it (as in Flow,
  // which keeps playing when the account's session is refused), skipping a route whose streams just
  // failed to play. If YouTube walls the anonymous visitor ("confirm you're not a bot"), a fresh
  // visitor id is tried once.
  if (!video && !opts.file) {
    const sessions = isSignedIn() ? [ytAnon, yt] : [ytAnon];
    let freshTried = false;
    for (const get of sessions) {
      const route: StreamRoute = get === ytAnon ? 'vision-anon' : 'vision-account';
      if (!routeOk(route)) continue;
      try {
        const s = await visionAudioHls(await get(), videoId, quality);
        if (!s && get === ytAnon && lastBotWall && !freshTried) {
          freshTried = true;
          lastBotWall = false;
          anon = null; // a new visitor id, tried once after the other sessions
          sessions.push(ytAnon);
          continue;
        }
        if (s) {
          s.route = route;
          streamCache.set(key, s);
          return s;
        }
      } catch (e) {
        console.warn(`[stream] visionOS ${get === ytAnon ? 'anonymous' : 'account'} failed for ${videoId}:`, e instanceof Error ? e.message : e);
      }
    }
  }
  // Checked Dec 2026: IOS and YouTube Kids audio files load all the way; Android VR's are refused
  // past the first part (403), so it comes after them.
  const clients = ['YTMUSIC', 'IOS', 'YTKIDS', 'ANDROID_VR', 'TV'];
  let last: unknown;
  for (const client of clients) {
    try {
      const info: any = client === 'YTMUSIC' ? await c.music.getInfo(videoId) : await c.getInfo(videoId, { client: client as any });
      const fmt = video
        ? info.chooseFormat({ type: 'video+audio', quality: quality === 'high' ? 'best' : '360p' })
        : info.chooseFormat({ type: 'audio', quality: quality === 'high' ? 'best' : 'bestefficiency', format: 'mp4' });
      const url: string = await fmt.decipher(c.session.player);
      const exp = Number(/[?&]expire=(\d+)/.exec(url)?.[1] ?? 0) * 1000 || Date.now() + 5 * 3600_000;
      const s: Stream = {
        url,
        mime: fmt.mime_type,
        bitrate: fmt.bitrate,
        itag: fmt.itag,
        loudnessDb: info.player_config?.audio_config?.loudness_db ?? fmt.loudness_db,
        expiresAt: exp,
        contentLength: fmt.content_length,
        route: 'file',
      };
      streamCache.set(key, s);
      return s;
    } catch (e) {
      last = e;
    }
  }
  throw last instanceof Error ? last : new Error('No playable stream');
}

/** A stream already resolved and still fresh, without any network call (null if none). */
export function peekStream(videoId: string, quality: 'high' | 'low' = 'high'): Stream | null {
  const hit = streamCache.get(`${videoId}:${quality}:a`);
  return hit && hit.expiresAt - Date.now() > 10 * 60_000 ? hit : null;
}

export interface VideoInfo {
  id: string;
  title: string;
  author: string;
  channelId?: string;
  views?: number;
  duration?: number;
  thumb?: string;
  /** Adaptive HLS master (YouTube's, or a local one built from the adaptive files): the player picks the rendition. */
  hls?: string;
  /** Single muxed file (usually 360p) when no HLS manifest is offered. */
  file?: string;
}

/** What the video player needs: an HD stream and the video's details. */
export async function videoInfo(videoId: string): Promise<VideoInfo> {
  let info: any = null;
  let hls: string | undefined;
  // A real HLS manifest streams the whole video. IOS first, then visionOS (which answers for most
  // songs the IOS client gives no manifest for). The adaptive fallback below uses plain file URLs that
  // YouTube cuts off after the first chunk, so it stalls (most visibly after seeking forward).
  search: for (const client of ['IOS', 'VISIONOS']) {
    for (const get of [ytAnon, yt]) {
      const who = `${get === ytAnon ? 'anonymous' : 'account'} ${client}`;
      try {
        const got: any = await (await get()).getInfo(videoId, { client: client as any });
        if (!info || got?.basic_info?.title) info = got;
        hls = got?.streaming_data?.hls_manifest_url;
        if (hls) break search;
        console.warn(`[video] ${who} client gave no HLS for ${videoId}: ${got?.playability_status?.status ?? 'no status'} ${got?.playability_status?.reason ?? ''}`);
      } catch (e) {
        console.warn(`[video] ${who} client failed for ${videoId}:`, e instanceof Error ? e.message : e);
      }
    }
  }
  const b = info?.basic_info ?? {};
  if (!hls) {
    // No manifest: build one from the separate video and audio files, so every quality is offered.
    const set = pickAdaptive(info?.streaming_data?.adaptive_formats ?? []);
    if (set && canHostHls) {
      try {
        hls = await buildAdaptiveHls(videoId, set);
      } catch (e) {
        console.warn(`[video] adaptive playlist failed for ${videoId}:`, e instanceof Error ? e.message : e);
      }
    }
  }
  const file = hls ? undefined : (await resolveStream(videoId, 'high', true)).url;
  const thumbs: { url: string; width?: number }[] = b.thumbnail ?? [];
  return {
    id: videoId,
    title: b.title ?? '',
    author: b.author ?? b.channel?.name ?? '',
    channelId: b.channel_id,
    views: typeof b.view_count === 'number' ? b.view_count : undefined,
    duration: b.duration,
    thumb: [...thumbs].sort((x, y) => (y.width ?? 0) - (x.width ?? 0))[0]?.url,
    hls,
    file,
  };
}

export interface RelatedVideo {
  id: string;
  title: string;
  thumb?: string;
  duration?: string;
  channel: string;
  avatar?: string;
  meta: string;
}

export interface WatchPage {
  title: string;
  views?: string;
  ago?: string;
  likes?: number;
  description?: string;
  channel: { id?: string; name: string; avatar?: string; subscribers?: string };
  comments?: { count?: string; first?: { author: string; avatar?: string; text: string } };
  related: RelatedVideo[];
}

const short = (n: number) => Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

/** The watch page around a video: details, channel, a comments teaser and related videos. */
export async function watchPage(videoId: string): Promise<WatchPage> {
  const c = await yt();
  const info: any = await c.getInfo(videoId);
  const p = info.primary_info;
  const s = info.secondary_info;
  const owner = s?.owner?.author;
  const related: RelatedVideo[] = [];
  for (const x of info.watch_next_feed ?? []) {
    if (x?.type !== 'LockupView' || x.content_type !== 'VIDEO' || !x.content_id) continue;
    const rows: string[] = (x.metadata?.metadata?.metadata_rows ?? []).map((r: any) => (r.metadata_parts ?? []).map((m: any) => m.text?.toString?.() ?? '').filter(Boolean).join(' · '));
    const badge = x.content_image?.overlays?.flatMap((o: any) => o.badges ?? [])?.find((b: any) => b?.text)?.text;
    related.push({
      id: x.content_id,
      title: x.metadata?.title?.toString?.() ?? '',
      thumb: `https://i.ytimg.com/vi/${x.content_id}/hqdefault.jpg`,
      duration: badge,
      channel: rows[0] ?? '',
      avatar: x.metadata?.image?.avatar?.image?.[0]?.url,
      meta: rows.slice(1).join(' · '),
    });
  }
  let comments: WatchPage['comments'];
  try {
    const cm: any = await c.getComments(videoId);
    const first = cm.contents?.[0]?.comment;
    comments = {
      count: cm.header?.comments_count?.toString?.(),
      first: first ? { author: first.author?.name ?? '', avatar: first.author?.thumbnails?.[0]?.url, text: first.content?.toString?.() ?? '' } : undefined,
    };
  } catch {
    comments = undefined; // comments off, or not available signed out
  }
  const likes = info.basic_info?.like_count;
  return {
    title: p?.title?.toString?.() ?? info.basic_info?.title ?? '',
    views: p?.view_count?.short_view_count?.toString?.() ?? (info.basic_info?.view_count != null ? `${short(info.basic_info.view_count)} views` : undefined),
    ago: p?.relative_date?.toString?.() || p?.published?.toString?.(),
    likes: typeof likes === 'number' ? likes : undefined,
    description: s?.description?.toString?.(),
    channel: { id: info.basic_info?.channel_id, name: owner?.name ?? info.basic_info?.author ?? '', avatar: owner?.thumbnails?.[0]?.url, subscribers: s?.owner?.subscriber_count?.toString?.() },
    comments,
    related,
  };
}

/** Like, dislike or clear a rating on a video. */
export async function rateVideo(videoId: string, rating: 'like' | 'dislike' | 'none') {
  if (!isSignedIn()) return;
  const c = await yt();
  const path = rating === 'like' ? '/like/like' : rating === 'dislike' ? '/like/dislike' : '/like/removelike';
  await c.actions.execute(path, { target: { videoId } });
}

export const describeStream = (s?: Stream) => {
  if (!s) return '';
  const codec = s.mime.includes('opus') ? 'OPUS' : s.mime.includes('mp4a') ? 'AAC' : s.mime.split(';')[0];
  return `${codec} · ${Math.round(s.bitrate / 1000)} kbps`;
};

export interface Comment {
  id: string;
  author: string;
  avatar?: string;
  text: string;
  time?: string;
  likes?: string;
  replies?: string;
  pinned?: boolean;
}

/** YouTube comments for a video (the song's video page), with paging. */
export async function comments(videoId: string, sort: 'TOP_COMMENTS' | 'NEWEST_FIRST' = 'TOP_COMMENTS'): Promise<{ items: Comment[]; more?: () => Promise<{ items: Comment[]; more?: unknown }> }> {
  const c = await (await yt()).getComments(videoId, sort);
  type Page = Awaited<ReturnType<Innertube['getComments']>>;
  const map = (page: Page): Comment[] =>
    page.contents
      .map((t) => t.comment)
      .filter((x): x is NonNullable<typeof x> => !!x)
      .map((v) => ({
        id: v.comment_id,
        author: v.author?.name ?? 'Unknown',
        avatar: v.author?.best_thumbnail?.url,
        text: v.content?.toString() ?? '',
        time: v.published_time,
        likes: v.like_count,
        replies: v.reply_count,
        pinned: v.is_pinned,
      }));
  const wrap = (page: Page): { items: Comment[]; more?: () => Promise<{ items: Comment[]; more?: unknown }> } => ({
    items: map(page),
    more: page.has_continuation ? async () => wrap(await page.getContinuation()) : undefined,
  });
  return wrap(c);
}

export interface Episode extends Track {
  date?: string;
  length?: string;
  description?: string;
  progress?: number;
}

export interface Podcast {
  title: string;
  author?: string;
  thumb?: string;
  description?: string;
  episodes: Episode[];
  more?: () => Promise<{ episodes: Episode[]; more?: Podcast['more'] }>;
}

const runs = (x: any): string => x?.runs?.map((r: any) => r.text).join('') ?? x?.simpleText ?? '';
const rawThumb = (x: any): string => {
  const list = x?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? x?.croppedSquareThumbnailRenderer?.thumbnail?.thumbnails ?? [];
  return list[list.length - 1]?.url ?? '';
};

function rawEpisodes(contents: any[], show: { title: string; author?: string; thumb?: string }): Episode[] {
  const out: Episode[] = [];
  for (const c of contents ?? []) {
    const m = c.musicMultiRowListItemRenderer;
    const videoId = m?.onTap?.watchEndpoint?.videoId;
    if (!videoId) continue;
    const pp = m.playbackProgress?.musicPlaybackProgressRenderer;
    out.push({
      id: videoId,
      title: runs(m.title),
      artists: [{ name: show.author || show.title }],
      album: { name: show.title },
      thumb: rawThumb(m.thumbnail) || show.thumb || '',
      isVideo: true,
      date: runs(m.subtitle) || undefined,
      length: runs(pp?.durationText) || runs(pp?.playbackProgressText).replace(/^\s*•\s*/, '') || undefined,
      description: runs(m.description) || undefined,
      progress: pp?.playbackProgressPercentage ? pp.playbackProgressPercentage / 100 : undefined,
    });
  }
  return out;
}

/** A podcast show page (MPSP… browse id): header and episodes, with paging. Parsed from raw JSON. */
export async function podcast(id: string): Promise<Podcast> {
  const c = await yt();
  const res: any = await c.actions.execute('/browse', { browseId: id, client: 'YTMUSIC' });
  const d = res.data ?? res;
  const two = d.contents?.twoColumnBrowseResultsRenderer;
  const H = two?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.musicResponsiveHeaderRenderer ?? {};
  const shelf = two?.secondaryContents?.sectionListRenderer?.contents?.[0]?.musicShelfRenderer ?? {};
  const show = {
    title: runs(H.title),
    author: runs(H.straplineTextOne) || undefined,
    thumb: rawThumb(H.thumbnail) || undefined,
  };
  const description = runs(H.description?.musicDescriptionShelfRenderer?.description) || undefined;
  const page = (token?: string): Podcast['more'] =>
    token
      ? async () => {
          const r: any = await c.actions.execute('/browse', { continuation: token, client: 'YTMUSIC' });
          const cont = (r.data ?? r).continuationContents?.musicShelfContinuation ?? {};
          return { episodes: rawEpisodes(cont.contents, show), more: page(cont.continuations?.[0]?.nextContinuationData?.continuation) };
        }
      : undefined;
  return { ...show, description, episodes: rawEpisodes(shelf.contents, show), more: page(shelf.continuations?.[0]?.nextContinuationData?.continuation) };
}


// ── Account library sync (FEmusic_liked_*, like/like, subscription/*, playlist edits) ──

/** Every item of a library page (playlists, albums, artists), following continuations. */
export async function libraryAll(browseId: string, max = 1500): Promise<Item[]> {
  if (!isSignedIn()) return [];
  const c = await yt();
  const res = await c.actions.execute('/browse', { browseId, client: 'YTMUSIC' });
  const out: Item[] = [];
  try {
    let page: any = new YTMusic.Library(res as any, c.actions);
    for (const sec of page.contents ?? []) out.push(...toItems(sec.items ?? sec.contents));
    while (page.has_continuation && out.length < max) {
      try {
        page = await page.getContinuation();
      } catch {
        break;
      }
      out.push(...toItems(page.contents?.items ?? page.contents?.contents));
    }
  } catch {
    // youtubei.js's Library only knows Grid/MusicShelf; some accounts get the grid wrapped in an
    // ItemSection (and an empty library is an ItemSection with a message). Read the items wherever they are.
    let data: any = (res as any).data;
    let last: string | undefined;
    for (let pages = 0; data && out.length < max && pages < 60; pages++) {
      out.push(...libraryItems(data));
      const token = continuationToken(data);
      if (!token || token === last) break;
      last = token;
      try {
        data = (await c.actions.execute('/browse', { continuation: token, client: 'YTMUSIC' }) as any).data;
      } catch {
        break;
      }
    }
  }
  const seen = new Set<string>();
  return out.filter((i) => i.id && !seen.has(i.id) && seen.add(i.id));
}

/** Every album/artist/playlist card or row in a raw browse response, whatever it is nested in. */
function libraryItems(data: any): Item[] {
  try {
    const parsed: any = Parser.parseResponse(data);
    const memos = [parsed.contents_memo, parsed.continuation_contents_memo, parsed.on_response_received_actions_memo].filter(Boolean);
    const nodes: any[] = [];
    for (const m of memos) for (const type of ['MusicTwoRowItem', 'MusicResponsiveListItem']) nodes.push(...(m.get(type) ?? []));
    return toItems(nodes);
  } catch {
    return [];
  }
}

/** The next page's token: nextContinuationData (old grids) or a continuationItemRenderer (new). */
function continuationToken(data: any): string | undefined {
  let found: string | undefined;
  const walk = (o: any, depth: number) => {
    if (found || !o || typeof o !== 'object' || depth > 40) return;
    if (o.nextContinuationData?.continuation) { found = o.nextContinuationData.continuation; return; }
    if (o.continuationItemRenderer) {
      const t = o.continuationItemRenderer.continuationEndpoint?.continuationCommand?.token;
      if (t) { found = t; return; }
    }
    for (const k in o) walk(o[k], depth + 1);
  };
  walk(data, 0);
  return found;
}

/** All songs of a playlist (LM = your Liked Music), following continuations. */
export async function playlistAll(id: string, max = 3000): Promise<{ title: string; thumb?: string; description?: string; tracks: Track[] }> {
  const p = await playlist(id);
  const tracks = [...p.tracks];
  let more = p.more;
  while (more && tracks.length < max) {
    try {
      const n = await more();
      if (!n.length) break;
      tracks.push(...n);
    } catch {
      break;
    }
  }
  const seen = new Set<string>();
  return { title: p.title, thumb: p.thumb, description: p.description, tracks: tracks.filter((t) => t.id && !seen.has(t.id) && seen.add(t.id)) };
}

/** YouTube Music watch history, newest first, grouped as the site groups it (Today, Yesterday…). */
export async function ytHistory(): Promise<{ day: string; tracks: Track[] }[]> {
  if (!isSignedIn()) return [];
  const res = await browse('FEmusic_history');
  return shelvesOfBrowse(res).map((s) => ({ day: s.title, tracks: s.items.filter((i) => i.kind === 'song' || i.kind === 'video').map((i) => toTrack(i)) }));
}

/** Saves or removes an album / someone's playlist in your YouTube library. */
export async function ytSavePlaylist(playlistId: string, save: boolean) {
  if (!isSignedIn() || !playlistId) return;
  const c = await yt();
  await c.actions.execute(save ? '/like/like' : '/like/removelike', { target: { playlistId }, client: 'YTMUSIC' });
}

/** Subscribes to / unsubscribes from an artist's channel. */
export async function ytSubscribe(channelId: string, on: boolean) {
  if (!isSignedIn() || !channelId.startsWith('UC')) return;
  const c = await yt();
  await c.actions.execute(on ? '/subscription/subscribe' : '/subscription/unsubscribe', { channelIds: [channelId], client: 'YTMUSIC' });
}

/** An album's audio playlist id (OLAK5uy…), which is what YouTube saves to the library. */
export async function albumPlaylistId(browseId: string): Promise<string | undefined> {
  if (!browseId.startsWith('MPRE')) return browseId;
  return (await album(browseId)).playlistId;
}

export async function ytCreatePlaylist(title: string, videoIds: string[], description?: string): Promise<string | undefined> {
  if (!isSignedIn()) return undefined;
  const c = await yt();
  const r: any = await c.actions.execute('/playlist/create', { title, description: description ?? '', privacyStatus: 'PRIVATE', videoIds, client: 'YTMUSIC' });
  return r?.data?.playlistId;
}

export async function ytAddToPlaylist(playlistId: string, videoIds: string[]) {
  if (!isSignedIn() || !videoIds.length) return;
  const c = await yt();
  await c.actions.execute('/browse/edit_playlist', {
    playlistId,
    actions: videoIds.map((addedVideoId) => ({ action: 'ACTION_ADD_VIDEO', addedVideoId, dedupeOption: 'DEDUPE_OPTION_SKIP' })),
    client: 'YTMUSIC',
  });
}

export async function ytRemoveFromPlaylist(playlistId: string, videoIds: string[]) {
  if (!isSignedIn() || !videoIds.length) return;
  const c = await yt();
  await c.playlist.removeVideos(playlistId, videoIds);
}

export async function ytRenamePlaylist(playlistId: string, name: string) {
  if (!isSignedIn()) return;
  const c = await yt();
  await c.actions.execute('/browse/edit_playlist', { playlistId, actions: [{ action: 'ACTION_SET_PLAYLIST_NAME', playlistName: name }], client: 'YTMUSIC' });
}

export async function ytDeletePlaylist(playlistId: string) {
  if (!isSignedIn()) return;
  const c = await yt();
  await c.actions.execute('/playlist/delete', { playlistId, client: 'YTMUSIC' });
}
