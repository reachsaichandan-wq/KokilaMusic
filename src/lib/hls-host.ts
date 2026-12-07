import { requireOptionalNativeModule } from 'expo';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

// Playlists the app builds itself. Android's player reads them from files; AVPlayer on iOS streams
// HLS only over http(s), so there a small loopback server (modules/hls-server) serves them.

interface HlsServer {
  start(): Promise<number>;
  put(path: string, body: string): void;
  drop(prefix: string): void;
}

const server = Platform.OS === 'ios' ? requireOptionalNativeModule<HlsServer>('HlsServer') : null;

/** False on an iOS build made before the playlist server was added. */
export const canHostHls = Platform.OS !== 'ios' || !!server;

/** Unguessable per launch, so other apps on the device cannot read the playlists by path. */
const token = `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;

/** Stores a playlist and returns the URI the player opens it from. */
export async function publishPlaylist(folder: string, name: string, text: string): Promise<string> {
  const safe = folder.replace(/[^\w-]/g, '');
  if (server) {
    const port = await server.start(); // restarts the listener if iOS closed it in the background
    const path = `/${token}/${safe}/${name}`;
    server.put(path, text);
    return `http://127.0.0.1:${port}${path}`;
  }
  const dir = new Directory(Paths.cache, `hls-${safe}`);
  if (!dir.exists) dir.create({ intermediates: true });
  const f = new File(dir, name);
  if (f.exists) f.delete();
  f.create();
  f.write(text);
  return f.uri;
}
