import { create } from 'zustand';

import { applyTheme } from '@/constants/theme';

import { kvGet, kvSet } from './db';
import { deviceLanguage } from './i18n';

export type PlayerStyle = 'ytm' | 'aurora' | 'glass' | 'classic' | 'expressive' | 'waveform' | 'spotify';

export type LyricsSource = 'lrclib' | 'youtube';

export interface Settings {
  // content
  language: string;
  location: string;
  // audio
  quality: 'high' | 'low';
  normalizeVolume: boolean;
  playbackSpeed: number;
  autoplayRadio: boolean;
  resumeOnStart: boolean;
  /** Save the next songs of the queue while one plays, for weak or no network. */
  preloadSongs: boolean;
  /** …also on mobile data (not only Wi-Fi). */
  preloadOnCellular: boolean;
  // ui
  blurBackground: boolean;
  playerStyle: PlayerStyle;
  theme: 'dark' | 'amoled';
  marquee: boolean;
  // history
  localTracking: boolean;
  saveSearchHistory: boolean;
  // lyrics
  lyricsSources: LyricsSource[];
  lyricsOffsetMs: number;
  // SponsorBlock
  sponsorBlock: boolean;
  sponsorCategories: string[];
  dislikes: boolean;
  // Last.fm (user's own API account)
  lastfmKey: string;
  lastfmSecret: string;
  lastfmSession: string;
  lastfmUser: string;
  lastfmScrobble: boolean;
  lastfmNowPlaying: boolean;
  // Listen Together
  togetherName: string;
  togetherServer: string;
  togetherEnabled: boolean;
  // Microsoft Clarity usage analytics
  analytics: boolean;
  // downloads
  downloadQuality: 'high' | 'low';
  wifiOnlyDownloads: boolean;
  // YouTube account (cookie kept in SecureStore, not here)
  signedInName: string;
  /** Google account photo URL (public image, not a secret). */
  signedInPhoto: string;
  // first-run intro (Splash → Welcome) finished
  onboarded: boolean;
}

export const DEFAULTS: Settings = {
  // Phone language when the app has it; saved settings keep the user's choice.
  language: deviceLanguage(),
  location: 'US',
  quality: 'high',
  normalizeVolume: true,
  playbackSpeed: 1,
  autoplayRadio: true,
  resumeOnStart: true,
  preloadSongs: true,
  preloadOnCellular: true,
  blurBackground: true,
  playerStyle: 'ytm',
  theme: 'dark',
  marquee: false,
  localTracking: true,
  saveSearchHistory: true,
  lyricsSources: ['lrclib', 'youtube'],
  lyricsOffsetMs: 0,
  sponsorBlock: true,
  sponsorCategories: ['sponsor', 'selfpromo', 'interaction', 'intro', 'outro', 'music_offtopic'],
  dislikes: false,
  lastfmKey: '',
  lastfmSecret: '',
  lastfmSession: '',
  lastfmUser: '',
  lastfmScrobble: true,
  lastfmNowPlaying: true,
  togetherName: '',
  togetherServer: 'wss://metroserverx.meowery.eu/ws',
  togetherEnabled: false,
  analytics: true,
  downloadQuality: 'high',
  wifiOnlyDownloads: true,
  signedInName: '',
  signedInPhoto: '',
  onboarded: false,
};

interface Store extends Settings {
  hydrated: boolean;
  hydrate: () => void;
  set: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  reset: () => void;
}

export const useSettings = create<Store>((set, get) => ({
  ...DEFAULTS,
  hydrated: false,
  hydrate: () => {
    const saved = kvGet<Partial<Settings>>('settings', {});
    // AI features were removed: drop any stored provider, key and translation setting.
    for (const k of ['aiBaseUrl', 'aiKey', 'aiModel', 'lyricsTranslate']) delete (saved as Record<string, unknown>)[k];
    // Users from before onboarding existed (they have saved settings) skip the intro.
    const onboarded = saved.onboarded ?? Object.keys(saved).length > 0;
    // One-time switch to the Spotify-style player as the default; picking another style afterwards sticks.
    if (!kvGet<boolean>('migrated.spotify', false)) {
      if (saved.playerStyle) saved.playerStyle = 'spotify';
      kvSet('migrated.spotify', true);
    }
    // One-time switch to the YouTube Music layout as the default; picking another style afterwards sticks.
    if (!kvGet<boolean>('migrated.ytm', false)) {
      if (saved.playerStyle) saved.playerStyle = 'ytm';
      kvSet('migrated.ytm', true);
    }
    // A lyrics source that was removed may still be in saved settings; keep only the current ones.
    if (saved.lyricsSources) saved.lyricsSources = saved.lyricsSources.filter((x) => x === 'lrclib' || x === 'youtube');
    applyTheme(saved.theme ?? DEFAULTS.theme);
    set({ ...DEFAULTS, ...saved, onboarded, hydrated: true });
  },
  set: (key, value) => {
    set({ [key]: value } as Partial<Store>);
    const { hydrated, hydrate, set: _s, reset, ...rest } = get();
    kvSet('settings', rest);
  },
  reset: () => {
    set({ ...DEFAULTS });
    kvSet('settings', DEFAULTS);
  },
}));

export const settings = () => useSettings.getState();
