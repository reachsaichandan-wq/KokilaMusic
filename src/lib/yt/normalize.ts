import type { ArtistRef, Item, Kind, Shelf, Track } from '../types';

export const txt = (t: any): string => {
  if (t == null) return '';
  if (typeof t === 'string') return t;
  if (typeof t.text === 'string') return t.text;
  if (Array.isArray(t.runs)) return t.runs.map((r: any) => r.text).join('');
  return typeof t.toString === 'function' && t.toString !== Object.prototype.toString ? t.toString() : '';
};

export const bestThumb = (n: any): string => {
  const arr: any[] =
    n?.thumbnail?.contents ??
    n?.thumbnails ??
    (Array.isArray(n?.thumbnail) ? n.thumbnail : n?.thumbnail?.thumbnails) ??
    (Array.isArray(n) ? n : []) ??
    [];
  const best = [...arr].sort((a, b) => (b?.width ?? 0) - (a?.width ?? 0))[0];
  return upscale(best?.url ?? '');
};

/** googleusercontent thumbnails accept a size suffix; ask for a crisp 544px square. */
export const upscale = (url: string, size = 544) =>
  url.replace(/=w\d+-h\d+/, `=w${size}-h${size}`).replace(/^\/\//, 'https://');

const KIND: Record<string, Kind> = {
  song: 'song',
  video: 'video',
  non_music_track: 'video',
  album: 'album',
  playlist: 'playlist',
  artist: 'artist',
  library_artist: 'artist',
  podcast_show: 'podcast',
  episode: 'episode',
};

const kindFromEndpoint = (ep: any): Kind => {
  const p = ep?.payload ?? {};
  if (p.videoId) return 'song';
  const b: string = p.browseId ?? '';
  if (b.startsWith('MPRE')) return 'album';
  if (b.startsWith('UC')) return 'artist';
  if (b.startsWith('VL') || p.playlistId) return 'playlist';
  if (b.startsWith('MPSP')) return 'podcast';
  if (b.startsWith('FEmusic_moods_and_genres_category')) return 'mood';
  return 'unknown';
};

const artistsOf = (n: any): ArtistRef[] =>
  (n?.artists ?? n?.authors ?? (n?.author ? [n.author] : []))
    .map((a: any) => ({ name: a?.name ?? txt(a), id: a?.channel_id }))
    .filter((a: ArtistRef) => a.name);

export function toItem(n: any): Item | null {
  if (!n) return null;
  if (n.type === 'MusicNavigationButton') {
    const p = n.endpoint?.payload ?? {};
    return { kind: 'mood', id: p.browseId ?? txt(n.button_text), title: txt(n.button_text), artists: [], thumb: '', params: p.params, color: n.color ? `#${(n.color >>> 0).toString(16).slice(-6).padStart(6, '0')}` : undefined };
  }
  if (n.type === 'PlaylistPanelVideo') {
    return {
      kind: 'song', id: n.video_id, title: txt(n.title), artists: artistsOf(n), thumb: bestThumb(n),
      duration: n.duration?.seconds, album: n.album ? { id: n.album.id, name: n.album.name } : undefined,
    };
  }
  const ep = n.endpoint ?? n.on_tap ?? n.navigation_endpoint;
  const p = ep?.payload ?? {};
  let id: string | undefined = n.id ?? p.videoId ?? p.browseId ?? p.playlistId;
  if (!id) return null;
  let kind: Kind = KIND[n.item_type] ?? kindFromEndpoint(ep);
  if (kind === 'playlist' && id.startsWith('VL')) id = id.slice(2);
  if (id.startsWith('MPSP')) kind = 'podcast';
  if (kind === 'unknown' && id.length === 11) kind = 'song';
  return {
    kind,
    id,
    title: txt(n.title) || n.name || '',
    subtitle: txt(n.subtitle) || undefined,
    artists: artistsOf(n),
    album: n.album ? { id: n.album.id, name: n.album.name } : undefined,
    duration: n.duration?.seconds,
    thumb: bestThumb(n),
    playlistId: p.playlistId,
    params: p.params,
  };
}

export const toItems = (arr: any[] | undefined): Item[] =>
  (arr ?? []).map(toItem).filter((x): x is Item => !!x && !!x.title);

export function toShelf(s: any): Shelf | null {
  if (!s) return null;
  const title = txt(s.header?.title) || txt(s.title) || '';
  const items = toItems(s.contents ?? s.items);
  if (!items.length) return null;
  const more = s.header?.more_content?.endpoint?.payload ?? s.bottom_endpoint?.payload ?? s.header?.endpoint?.payload;
  const allSongs = items.every((i) => i.kind === 'song' || i.kind === 'video');
  return {
    title,
    subtitle: txt(s.header?.strapline) || undefined,
    items,
    browseId: more?.browseId,
    params: more?.params,
    layout: s.type === 'MusicShelf' || (allSongs && s.num_items_per_column > 1) ? 'list' : items[0]?.kind === 'mood' ? 'chips' : 'carousel',
  };
}

export const toShelves = (arr: any[] | undefined): Shelf[] => (arr ?? []).map(toShelf).filter((x): x is Shelf => !!x);

export const toTrack = (i: Item, fallbackArtists?: ArtistRef[], fallbackThumb?: string, album?: { id?: string; name: string }): Track => ({
  id: i.id,
  title: i.title,
  artists: i.artists.length ? i.artists : fallbackArtists ?? [],
  album: i.album ?? album,
  duration: i.duration,
  thumb: i.thumb || fallbackThumb || '',
  isVideo: i.kind === 'video',
});
