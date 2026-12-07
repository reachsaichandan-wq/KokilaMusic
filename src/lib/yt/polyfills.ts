/* Minimal globals youtubei.js expects that Hermes does not provide. Import before youtubei.js. */
const g = globalThis as any;

if (typeof g.CustomEvent === 'undefined') {
  class CustomEventPoly<T = unknown> {
    type: string;
    detail: T | undefined;
    constructor(type: string, init?: { detail?: T }) {
      this.type = type;
      this.detail = init?.detail;
    }
  }
  g.CustomEvent = CustomEventPoly;
}

if (typeof g.EventTarget === 'undefined') {
  class EventTargetPoly {
    #l = new Map<string, Set<(e: any) => void>>();
    addEventListener(t: string, fn: (e: any) => void) {
      if (!this.#l.has(t)) this.#l.set(t, new Set());
      this.#l.get(t)!.add(fn);
    }
    removeEventListener(t: string, fn: (e: any) => void) {
      this.#l.get(t)?.delete(fn);
    }
    dispatchEvent(e: { type: string }) {
      this.#l.get(e.type)?.forEach((fn) => fn(e));
      return true;
    }
  }
  g.EventTarget = EventTargetPoly;
}

if (!g.crypto) g.crypto = {};
if (typeof g.crypto.getRandomValues !== 'function') {
  g.crypto.getRandomValues = (arr: Uint8Array) => {
    for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
    return arr;
  };
}
if (typeof g.crypto.randomUUID !== 'function') {
  g.crypto.randomUUID = () =>
    'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c: string) => {
      const r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });
}

export {};

// Hermes ships TextEncoder; add a UTF-8 TextDecoder only if the engine lacks one.
if (typeof g.TextDecoder === 'undefined') {
  class Utf8Decoder {
    readonly encoding = 'utf-8';
    decode(input?: ArrayBuffer | ArrayBufferView) {
      if (!input) return '';
      const b = input instanceof ArrayBuffer ? new Uint8Array(input) : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
      let out = '';
      for (let i = 0; i < b.length; ) {
        const c = b[i++];
        let cp: number;
        if (c < 0x80) cp = c;
        else if (c < 0xe0) cp = ((c & 0x1f) << 6) | (b[i++] & 0x3f);
        else if (c < 0xf0) cp = ((c & 0x0f) << 12) | ((b[i++] & 0x3f) << 6) | (b[i++] & 0x3f);
        else cp = ((c & 0x07) << 18) | ((b[i++] & 0x3f) << 12) | ((b[i++] & 0x3f) << 6) | (b[i++] & 0x3f);
        out += String.fromCodePoint(cp);
      }
      return out;
    }
  }
  g.TextDecoder = Utf8Decoder;
}
