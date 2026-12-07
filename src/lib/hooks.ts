import { useEffect, useState } from 'react';

/**
 * Runs an async loader when `deps` change (or on `reload()`), without
 * setting state synchronously inside the effect. Data from an older key is hidden.
 */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [nonce, setNonce] = useState(0);
  const key = `${JSON.stringify(deps)}:${nonce}`;
  const [res, setRes] = useState<{ key: string; data?: T; error?: unknown } | null>(null);

  useEffect(() => {
    let live = true;
    load().then(
      (data) => { if (live) setRes({ key, data }); },
      (error) => { if (live) setRes({ key, error }); },
    );
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const cur = res?.key === key ? res : null;
  return {
    data: cur?.data,
    error: cur?.error,
    loading: !cur,
    reload: () => setNonce((n) => n + 1),
    /** Replace the loaded data (pagination, local edits). */
    set: (data: T) => setRes({ key, data }),
  };
}

/** Current time, refreshed every `everyMs`. */
export function useNow(everyMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}
