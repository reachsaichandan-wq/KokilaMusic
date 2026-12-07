import { useRef } from 'react';
import { View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

/**
 * YouTube's player script must run to decipher stream URLs. Hermes cannot compile arbitrary
 * source at runtime in release builds, so the code runs inside an invisible WebView (JavaScriptCore
 * on iOS). Nothing leaves the device: the WebView has no URL, only this evaluator page.
 */
type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };

let webview: WebView | null = null;
let ready = false;
const waiters: (() => void)[] = [];
const pending = new Map<number, Pending>();
let seq = 0;

const HTML = `<!doctype html><html><body><script>
window.__run = function (id, code) {
  try {
    var out = (new Function(code))();
    Promise.resolve(out).then(function (v) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ id: id, ok: true, value: v }));
    }, function (e) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ id: id, ok: false, error: String(e && e.message || e) }));
    });
  } catch (e) {
    window.ReactNativeWebView.postMessage(JSON.stringify({ id: id, ok: false, error: String(e && e.message || e) }));
  }
};
window.ReactNativeWebView.postMessage(JSON.stringify({ ready: true }));
</script></body></html>`;

function waitReady(ms = 8000): Promise<void> {
  if (ready) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Stream decoder did not start')), ms);
    waiters.push(() => { clearTimeout(t); resolve(); });
  });
}

/** Hermes can compile source at runtime in dev builds and most release builds; try it first. */
let hermesOk: boolean | null = null;
async function evalHermes<T>(code: string): Promise<T | typeof NOPE> {
  if (hermesOk === false) return NOPE;
  try {
    const out = await (new Function(code) as () => T)();
    hermesOk = true;
    return out;
  } catch (e) {
    if (hermesOk === null) {
      hermesOk = false;
      console.warn('[decoder] Hermes eval unavailable, using WebView:', e instanceof Error ? e.message : e);
    }
    return NOPE;
  }
}
const NOPE = Symbol('nope');

/** Runs `code` (a function body that returns a value) and resolves with that value. */
export async function evaluateInSandbox<T = unknown>(code: string, timeoutMs = 15000): Promise<T> {
  const h = await evalHermes<T>(code);
  if (h !== NOPE) return h as T;
  await waitReady();
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Evaluator timed out'));
    }, timeoutMs);
    pending.set(id, {
      resolve: (v) => { clearTimeout(timer); resolve(v as T); },
      reject: (e) => { clearTimeout(timer); reject(e); },
    });
    webview?.injectJavaScript(`window.__run(${id}, ${JSON.stringify(code)}); true;`);
  });
}

export function EvaluatorHost() {
  const ref = useRef<any>(null);
  const onMessage = (e: WebViewMessageEvent) => {
    let msg: any;
    try { msg = JSON.parse(e.nativeEvent.data); } catch { return; }
    if (msg.ready) {
      webview = ref.current;
      ready = true;
      waiters.splice(0).forEach((w) => w());
      return;
    }
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.ok) p.resolve(msg.value);
    else p.reject(new Error(msg.error));
  };
  return (
    <View pointerEvents="none" style={{ width: 1, height: 1, position: 'absolute', left: -10, top: -10, opacity: 0.01 }}>
      <WebView
        ref={ref}
        source={{ html: HTML }}
        originWhitelist={['*']}
        javaScriptEnabled
        onMessage={onMessage}
        style={{ width: 1, height: 1 }}
      />
    </View>
  );
}
