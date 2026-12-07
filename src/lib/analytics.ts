import { NativeModules } from 'react-native';

import { useSettings } from '@/lib/settings';

// Microsoft Clarity usage analytics (session replays, heatmaps). Off when the user turns off
// Settings → About → Share usage data, paused on screens that show account details (sign-in).
// Builds made before the Clarity native module was added skip it instead of crashing: the
// package creates a NativeEventEmitter at import time, which throws when the module is missing.

const PROJECT_ID = 'zpcjiivxmt';

type ClarityApi = typeof import('@microsoft/react-native-clarity');
const Clarity: ClarityApi | undefined = NativeModules.Clarity
  ? // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when the native module exists
    (require('@microsoft/react-native-clarity') as ClarityApi)
  : undefined;

let started = false;
let held = 0; // screens currently asking for a pause

function apply(on: boolean) {
  if (!Clarity) return;
  if (on && !started) {
    started = true;
    Clarity.initialize(PROJECT_ID, { logLevel: __DEV__ ? Clarity.LogLevel.Warning : Clarity.LogLevel.None });
    if (held) Clarity.pause().catch(() => {});
    return;
  }
  if (!started) return;
  (on && !held ? Clarity.resume() : Clarity.pause()).catch(() => {});
}

/** Starts Clarity if allowed and follows the setting from then on. Call once, after settings load. */
export function startAnalytics() {
  if (!Clarity) return;
  apply(useSettings.getState().analytics);
  useSettings.subscribe((s, prev) => {
    if (s.analytics !== prev.analytics) apply(s.analytics);
  });
}

/** Stops recording while a sensitive screen is open. Returns the function that ends the pause. */
export function holdAnalytics() {
  held++;
  if (started) Clarity?.pause().catch(() => {});
  let done = false;
  return () => {
    if (done) return;
    done = true;
    held = Math.max(0, held - 1);
    if (!held) apply(useSettings.getState().analytics);
  };
}

/** Names the screen in Clarity recordings. */
export function analyticsScreen(name: string) {
  if (started && Clarity) Clarity.setCurrentScreenName(name).catch(() => {});
}
