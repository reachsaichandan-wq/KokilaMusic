import { Alert } from 'react-native';
import * as Network from 'expo-network';
import { Directory, File, Paths } from 'expo-file-system';
import { create } from 'zustand';

import { getSong, setDownload, upsertSong } from './db';
import { clearPreload } from './preload';
import { settings } from './settings';
import type { Track } from './types';
import { resolveStream } from './yt/client';

import { tr } from '@/lib/i18n';
const dir = () => {
  const d = new Directory(Paths.document, 'downloads');
  if (!d.exists) d.create({ intermediates: true });
  return d;
};

interface DlState {
  active: Record<string, number>; // id -> progress 0..1
  version: number;
  /** Downloads finished since the Library was last opened (the Library tab's badge). */
  unseen: number;
}
export const useDownloads = create<DlState>(() => ({ active: {}, version: 0, unseen: 0 }));
export const markDownloadsSeen = () => {
  if (useDownloads.getState().unseen) useDownloads.setState({ unseen: 0 });
};
const bump = (p: Partial<DlState>) => useDownloads.setState((s) => ({ ...s, ...p, version: s.version + 1 }));

let lastWifiWarn = 0;

export async function download(t: Track) {
  const existing = getSong(t.id);
  if (existing?.downloadState === 'done' || useDownloads.getState().active[t.id] != null) return;
  upsertSong(t);
  if (settings().wifiOnlyDownloads) {
    const net = await Network.getNetworkStateAsync().catch(() => null);
    if (net && net.type !== Network.NetworkStateType.WIFI && net.type !== Network.NetworkStateType.ETHERNET) {
      setDownload(t.id, null);
      if (Date.now() - lastWifiWarn > 10_000) {
        lastWifiWarn = Date.now();
        Alert.alert(tr('Wi-Fi only'), tr('Downloads are set to Wi-Fi only. Connect to Wi-Fi or change it in Settings.'));
      }
      return;
    }
  }
  setDownload(t.id, 'downloading');
  bump({ active: { ...useDownloads.getState().active, [t.id]: 0 } });
  try {
    const s = await resolveStream(t.id, settings().downloadQuality, false, { file: true });
    const ext = s.mime.includes('webm') ? 'webm' : 'm4a';
    const target = new File(dir(), `${t.id}.${ext}`);
    if (target.exists) target.delete();
    const task = File.createDownloadTask(s.url, target, {
      onProgress: ({ bytesWritten, totalBytes }: { bytesWritten: number; totalBytes: number }) => {
        const total = totalBytes || s.contentLength || 1;
        useDownloads.setState((st) => ({ ...st, active: { ...st.active, [t.id]: Math.min(1, bytesWritten / total) } }));
      },
    } as any);
    const file: File = (await task.downloadAsync()) ?? target;
    setDownload(t.id, 'done', file.uri, file.size ?? null);
    useDownloads.setState((st) => ({ unseen: st.unseen + 1 }));
  } catch {
    setDownload(t.id, 'failed');
  } finally {
    const { [t.id]: _, ...rest } = useDownloads.getState().active;
    bump({ active: rest });
  }
}

export const downloadAll = async (tracks: Track[]) => {
  for (const t of tracks) await download(t);
};

export function removeDownload(id: string) {
  const s = getSong(id);
  if (s?.filePath) {
    const f = new File(s.filePath);
    if (f.exists) f.delete();
  }
  setDownload(id, null);
  bump({});
}

export function downloadsSize(): number {
  const d = dir();
  return d.list().reduce((sum, e) => sum + (e instanceof File ? e.size ?? 0 : 0), 0);
}

export function cacheSize(): number {
  try {
    return new Directory(Paths.cache).size ?? 0;
  } catch {
    return 0;
  }
}

export function clearCache() {
  clearPreload();
  for (const e of new Directory(Paths.cache).list()) {
    try { e.delete(); } catch { /* in use */ }
  }
}

export const fmtBytes = (n: number) =>
  n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(0)} MB` : `${Math.round(n / 1e3)} KB`;
