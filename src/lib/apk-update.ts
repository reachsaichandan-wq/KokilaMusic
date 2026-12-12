import { requireOptionalNativeModule } from 'expo';
import Constants from 'expo-constants';
import { Linking, Platform } from 'react-native';

import { parseChanges, type Change } from './app-updates';
import { canCast } from './cast';
import { kvGet, kvSet } from './db';

// Some changes need a new APK, not an over-the-air update (native code: Chromecast, …). The newest
// APK is described in app.json, `extra.latestApk`, and that reaches every install by OTA; an Android
// install older than it shows a card with a link to download the new APK and install it over this one.
//
//   "latestApk": { "build": 8, "url": "https://…/KokilaMusic-1.0.0.apk", "notes": [{ "icon", "text", "t" }] }
//
// `build` is the APK's versionCode (EAS shows it). Bump it, and the notes, for every APK release.

export interface LatestApk {
  build: number;
  url: string;
  notes?: Change[];
}

/** Re-show the card this long after "Later". */
const SNOOZE_MS = 3 * 24 * 3600_000;

export function latestApk(): LatestApk | null {
  const raw = (Constants.expoConfig?.extra as { latestApk?: { build?: unknown; url?: unknown; notes?: unknown } } | undefined)?.latestApk;
  if (!raw || typeof raw.build !== 'number' || typeof raw.url !== 'string' || !raw.url.startsWith('https://')) return null;
  return { build: raw.build, url: raw.url, notes: parseChanges(raw.notes) };
}

/**
 * The versionCode of the installed APK. expo-application reports it; APKs from before it was added
 * don't have it, and there the Cast native code tells them apart: build 8 was the first with it.
 */
export function installedBuild(): number {
  const app = requireOptionalNativeModule<{ nativeBuildVersion?: string | null }>('ExpoApplication');
  const n = Number(app?.nativeBuildVersion);
  if (Number.isFinite(n) && n > 0) return n;
  return canCast ? 8 : 7;
}

/** The newer APK to offer, or null when this install is up to date or the card was snoozed. */
export function apkToOffer(): LatestApk | null {
  if (Platform.OS !== 'android' || __DEV__) return null;
  const latest = latestApk();
  if (!latest || installedBuild() >= latest.build) return null;
  const snoozed = kvGet<{ build: number; at: number } | null>('apk.snoozed', null);
  if (snoozed && snoozed.build === latest.build && Date.now() - snoozed.at < SNOOZE_MS) return null;
  return latest;
}

export const snoozeApk = (build: number) => kvSet('apk.snoozed', { build, at: Date.now() });

export const downloadApk = (url: string) => Linking.openURL(url).catch(() => {});
