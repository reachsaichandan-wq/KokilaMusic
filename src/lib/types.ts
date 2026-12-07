export type Kind = 'song' | 'video' | 'album' | 'playlist' | 'artist' | 'podcast' | 'episode' | 'mood' | 'unknown';

export interface ArtistRef {
  name: string;
  id?: string;
}

/** Any browsable YouTube Music entity, normalised from youtubei.js nodes. */
export interface Item {
  kind: Kind;
  id: string;
  title: string;
  subtitle?: string;
  artists: ArtistRef[];
  album?: { id?: string; name: string };
  duration?: number;
  thumb: string;
  playlistId?: string;
  params?: string;
  color?: string;
}

/** A playable entry in the queue. `id` is the YouTube videoId. */
export interface Track {
  id: string;
  title: string;
  artists: ArtistRef[];
  album?: { id?: string; name: string };
  duration?: number;
  thumb: string;
  isVideo?: boolean;
}

export interface Shelf {
  title: string;
  subtitle?: string;
  items: Item[];
  browseId?: string;
  params?: string;
  /** Rendering hint: list (quick picks), grid, card. */
  layout?: 'carousel' | 'list' | 'chips';
}

export interface Page {
  title: string;
  subtitle?: string;
  description?: string;
  thumb?: string;
  header?: Item;
  tracks: Track[];
  shelves: Shelf[];
  playlistId?: string;
  meta?: Record<string, string | undefined>;
}

export const artistNames = (a?: ArtistRef[]) => (a ?? []).map((x) => x.name).filter(Boolean).join(', ');

export const itemToTrack = (i: Item): Track => ({
  id: i.id,
  title: i.title,
  artists: i.artists,
  album: i.album,
  duration: i.duration,
  thumb: i.thumb,
  isVideo: i.kind === 'video',
});

export const fmtTime = (s?: number) => {
  if (s == null || !isFinite(s) || s < 0) return '0:00';
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, '0')}`;
};
