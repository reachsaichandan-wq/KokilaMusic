
import { isOwnBuild } from './env';

/**
 * WebKit cookie access for Google sign-in. The native module exists only in a
 * development or store build; in Expo Go it is missing, so callers get null and
 * the sign-in screen falls back to pasting a cookie.
 */
type CookieManagerT = {
  getCookieHeader: (url: string, opts: { iosCookieStore: 'webKit' }) => Promise<string>;
  clearAll: (opts: { iosCookieStore: 'webKit' }) => Promise<boolean>;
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
