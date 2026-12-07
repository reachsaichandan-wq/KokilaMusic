/* Small pure-JS hashes: SHA-1 (YouTube SAPISIDHASH auth) and MD5 (Last.fm api_sig). */

const utf8 = (s: string) => new TextEncoder().encode(s);
const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0');

export function sha1(str: string): string {
  const b = utf8(str);
  const len = b.length;
  const words = new Uint32Array((((len + 8) >> 6) + 1) * 16);
  for (let i = 0; i < len; i++) words[i >> 2] |= b[i] << (24 - (i % 4) * 8);
  words[len >> 2] |= 0x80 << (24 - (len % 4) * 8);
  words[words.length - 1] = len * 8;
  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);
  for (let i = 0; i < words.length; i += 16) {
    for (let t = 0; t < 16; t++) w[t] = words[i + t];
    for (let t = 16; t < 80; t++) {
      const x = w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16];
      w[t] = (x << 1) | (x >>> 31);
    }
    let a = h0, bb = h1, c = h2, d = h3, e = h4;
    for (let t = 0; t < 80; t++) {
      const f = t < 20 ? (bb & c) | (~bb & d) : t < 40 ? bb ^ c ^ d : t < 60 ? (bb & c) | (bb & d) | (c & d) : bb ^ c ^ d;
      const k = t < 20 ? 0x5a827999 : t < 40 ? 0x6ed9eba1 : t < 60 ? 0x8f1bbcdc : 0xca62c1d6;
      const tmp = (((a << 5) | (a >>> 27)) + f + e + k + w[t]) >>> 0;
      e = d; d = c; c = (bb << 30) | (bb >>> 2); bb = a; a = tmp;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + bb) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
  }
  return hex(h0) + hex(h1) + hex(h2) + hex(h3) + hex(h4);
}

export function md5(str: string): string {
  const b = utf8(str);
  const K = new Uint32Array(64).map((_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32));
  const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const n = ((b.length + 8) >> 6) + 1;
  const m = new Uint32Array(n * 16);
  for (let i = 0; i < b.length; i++) m[i >> 2] |= b[i] << ((i % 4) * 8);
  m[b.length >> 2] |= 0x80 << ((b.length % 4) * 8);
  m[n * 16 - 2] = b.length * 8;
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let i = 0; i < m.length; i += 16) {
    let A = a0, B = b0, Cc = c0, D = d0;
    for (let j = 0; j < 64; j++) {
      let F: number, g: number;
      if (j < 16) { F = (B & Cc) | (~B & D); g = j; }
      else if (j < 32) { F = (D & B) | (~D & Cc); g = (5 * j + 1) % 16; }
      else if (j < 48) { F = B ^ Cc ^ D; g = (3 * j + 5) % 16; }
      else { F = Cc ^ (B | ~D); g = (7 * j) % 16; }
      const s = S[(j >> 4) * 4 + (j % 4)];
      const tmp = D;
      D = Cc; Cc = B;
      const x = (A + F + K[j] + m[i + g]) >>> 0;
      B = (B + ((x << s) | (x >>> (32 - s)))) >>> 0;
      A = tmp;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + Cc) >>> 0; d0 = (d0 + D) >>> 0;
  }
  const le = (v: number) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255].map((x) => x.toString(16).padStart(2, '0')).join('');
  return le(a0) + le(b0) + le(c0) + le(d0);
}
