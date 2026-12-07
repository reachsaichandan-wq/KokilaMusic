
import { Platform } from 'react-native';
import { isOwnBuild } from './env';

/**
 * WebKit cookie access for Google sign-in. The native module exists only in a
 * development or store build; in Expo Go it is missing, so callers get null and
 * the sign-in screen falls back to pasting a cookie.
 */
type CookieManagerT = {
  getCookieHeader: (url: string, opts: { iosCookieStore: 'webKit' }) => Promise<string>;
  clearAll: (opts: { iosCookieStore: 'webKit' }) => Promise<boolean>;
  clearAllStores: () => Promise<boolean>;
  flush: () => Promise<void>;
};

let cached: CookieManagerT | null | undefined;

export function cookieManager(): CookieManagerT | null {
  if (cached !== undefined) return cached;
  cached = null;
  // Probe without throwing: requiring the package when the native side is absent
  // calls getEnforcing and logs an Invariant Violation even inside try/catch.
  if (!isOwnBuild) return cached;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cached = require('@preeternal/react-native-cookie-manager').default as CookieManagerT;
  } catch {
    cached = null;
  }
  return cached;
}

/**
 * Forget every web session (Google, YouTube) so the next sign-in starts at the account picker.
 * iOS keeps two cookie stores: WebKit (the sign-in page) and Foundation (the app's own requests,
 * which the sign-in page copies in through sharedCookiesEnabled); both are cleared, or the old
 * account signs straight back in. Android has one store, written to disk with flush().
 */
export async function clearWebSession(): Promise<void> {
  const cm = cookieManager();
  if (!cm) return;
  try {
    if (Platform.OS === 'ios') await cm.clearAllStores();
    else {
      await cm.clearAll({ iosCookieStore: 'webKit' });
      await cm.flush();
    }
  } catch {
    // best effort: the saved cookie is gone either way
  }
}
