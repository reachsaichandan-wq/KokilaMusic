import { create } from 'zustand';

export type Level = 'I' | 'W' | 'E';
export interface LogEntry { at: number; level: Level; tag: string; msg: string }

const MAX = 400;
export const useLog = create<{ entries: LogEntry[] }>(() => ({ entries: [] }));

export function log(level: Level, tag: string, msg: string) {
  const entries = useLog.getState().entries;
  useLog.setState({ entries: [{ at: Date.now(), level, tag, msg: msg.slice(0, 600) }, ...entries].slice(0, MAX) });
}

const text = (args: unknown[]) => args.map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : typeof a === 'string' ? a : (() => { try { return JSON.stringify(a); } catch { return String(a); } })())).join(' ');

let installed = false;
/** Keeps this session's warnings and errors in memory for Settings → App log. Never uploaded. */
export function installLogCapture() {
  if (installed) return;
  installed = true;
  const warn = console.warn;
  const error = console.error;
  console.warn = (...a: unknown[]) => { log('W', 'App', text(a)); warn(...a); };
  console.error = (...a: unknown[]) => { log('E', 'App', text(a)); error(...a); };
}

export const clearLog = () => useLog.setState({ entries: [] });
