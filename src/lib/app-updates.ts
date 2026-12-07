import { requireOptionalNativeModule } from 'expo';
import { AppState } from 'react-native';
import { create } from 'zustand';

// Over-the-air updates (EAS Update). Nothing is applied behind the user's back: the app looks for
// an update on launch and when it comes back to the front (at most every 30 minutes), downloads
// it, then shows "Update ready" so the user restarts when it suits them. Not restarting is fine:
// the downloaded update is used on the next cold start anyway.

// Builds made before expo-updates was added (older dev clients) have no ExpoUpdates native module,
// and importing 'expo-updates' there throws. Load it only when the native side exists.
type UpdatesApi = typeof import('expo-updates');
// eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when the native module exists
const Updates: UpdatesApi | undefined = requireOptionalNativeModule('ExpoUpdates') ? (require('expo-updates') as UpdatesApi) : undefined;
const enabled = !!Updates?.isEnabled && !__DEV__;

export type UpdatePhase = 'idle' | 'checking' | 'downloading' | 'ready' | 'none' | 'error' | 'unavailable';

interface UpdateState {
  phase: UpdatePhase;
  /** The release note given with `eas update --message`. */
  message?: string;
  error?: string;
  dismissed: boolean;
  checkedAt?: number;
}

export const useAppUpdate = create<UpdateState>(() => ({ phase: enabled ? 'idle' : 'unavailable', dismissed: false }));
const set = (p: Partial<UpdateState>) => useAppUpdate.setState(p);
const get = () => useAppUpdate.getState();

const EVERY_MS = 30 * 60_000;

/** Looks for an update and downloads it. `manual` checks even if one ran recently. */
export async function checkForAppUpdate(manual = false): Promise<UpdatePhase> {
  const s = get();
  if (s.phase === 'unavailable') return 'unavailable';
  if (s.phase === 'checking' || s.phase === 'downloading' || s.phase === 'ready') return s.phase;
  if (!manual && s.checkedAt && Date.now() - s.checkedAt < EVERY_MS) return s.phase;
  set({ phase: 'checking', error: undefined, checkedAt: Date.now() });
  try {
    const check = await Updates!.checkForUpdateAsync();
    if (!check.isAvailable) {
      set({ phase: 'none' });
      return 'none';
    }
    set({ phase: 'downloading', message: noteOf(check.manifest) });
    const got = await Updates!.fetchUpdateAsync();
    if (!got.isNew) {
      set({ phase: 'none' });
      return 'none';
    }
    set({ phase: 'ready', message: noteOf(got.manifest) ?? get().message, dismissed: false });
    return 'ready';
  } catch (e) {
    set({ phase: 'error', error: e instanceof Error ? e.message : String(e) });
    return 'error';
  }
}

/** Restarts into the downloaded update. */
export const applyAppUpdate = () => Updates?.reloadAsync().catch(() => {});
export const dismissAppUpdate = () => set({ dismissed: true });

/** What is running now: "Built-in" or the date of the update. */
export function currentBuildLabel() {
  if (!Updates || !enabled) return 'Development build';
  if (Updates.isEmbeddedLaunch || !Updates.createdAt) return 'Built-in version';
  return `Updated ${Updates.createdAt.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

function noteOf(manifest: unknown): string | undefined {
  const m = manifest as { metadata?: { message?: string }; extra?: { eas?: { message?: string } } } | undefined;
  const note = m?.metadata?.message ?? m?.extra?.eas?.message;
  return typeof note === 'string' && note.trim() ? note.trim() : undefined;
}

let started = false;
/** Starts the launch and come-back-to-the-app checks (once). */
export function startUpdateChecks() {
  if (started || get().phase === 'unavailable') return;
  started = true;
  setTimeout(() => void checkForAppUpdate(), 4000); // after the first screen has settled
  AppState.addEventListener('change', (a) => {
    if (a === 'active') void checkForAppUpdate();
  });
}
