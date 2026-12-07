import { Directory, File, Paths } from 'expo-file-system';

/**
 * youtubei.js cache on disk: the session data and YouTube's player script (~2 MB). Without it every
 * launch downloads and parses the player again before the first request, which made startup slow.
 */
export class DiskCache {
  cache_dir: string;
  private dir: Directory;

  constructor() {
    this.dir = new Directory(Paths.cache, 'youtubei');
    this.cache_dir = this.dir.uri;
    try {
      if (!this.dir.exists) this.dir.create({ intermediates: true, idempotent: true });
    } catch {}
  }

  private file(key: string) {
    return new File(this.dir, key.replace(/[^a-zA-Z0-9_.-]/g, '_'));
  }

  async get(key: string): Promise<ArrayBuffer | undefined> {
    try {
      const f = this.file(key);
      if (!f.exists) return undefined;
      const b = await f.bytes();
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    } catch {
      return undefined;
    }
  }

  async set(key: string, value: ArrayBuffer): Promise<void> {
    try {
      const f = this.file(key);
      if (!f.exists) f.create({ overwrite: true });
      await f.write(new Uint8Array(value));
    } catch {}
  }

  async remove(key: string): Promise<void> {
    try {
      const f = this.file(key);
      if (f.exists) f.delete();
    } catch {}
  }
}
