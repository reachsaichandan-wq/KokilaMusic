import * as SecureStore from 'expo-secure-store';

import { cookieManager } from './cookies';
import { kvSet } from './db';
import { settings } from './settings';
import { DiskCache } from './yt/cache';
import { syncIfStale, syncLibrary } from './sync';
import { accountInfo, configureClient, setYtCache } from './yt/client';

const KEY = 'yt.cookie';

/** The YouTube session cookie is the only secret this app keeps, in the iOS Keychain. */
export async function loadAccount() {
  setYtCache(new DiskCache());
  const cookie = (await SecureStore.getItemAsync(KEY)) ?? '';
  const s = settings();
  configureClient({ cookie, lang: s.language, location: s.location });
  // Earlier sign-ins could not read the account name (requests were not authenticated); fill it in now.
  if (cookie && (!s.signedInName || s.signedInName === 'Signed in' || !s.signedInPhoto)) {
    const wasBroken = !s.signedInName || s.signedInName === 'Signed in';
    accountInfo()
      .then((me) => {
        if (me?.name) settings().set('signedInName', me.name);
        if (me?.thumb) settings().set('signedInPhoto', me.thumb);
        // The earlier sync ran signed out and found nothing; pull the real library now.
        if (me?.name && wasBroken) syncLibrary().catch(() => {});
      })
      .catch(() => {});
  }
  if (cookie) setTimeout(() => syncIfStale(), 4000); // after the first screen has loaded
}

export async function saveCookie(cookie: string, name = '', photo = '') {
  await SecureStore.setItemAsync(KEY, cookie);
  settings().set('signedInName', name);
  settings().set('signedInPhoto', photo);
  const s = settings();
  configureClient({ cookie, lang: s.language, location: s.location });
  if (name) syncLibrary().catch(() => {});
}

export async function signOut() {
  await SecureStore.deleteItemAsync(KEY);
  await cookieManager()?.clearAll({ iosCookieStore: 'webKit' }).catch(() => {});
  settings().set('signedInName', '');
  settings().set('signedInPhoto', '');
  // A different account must not be diffed against this one's snapshots.
  for (const k of ['liked', 'playlists', 'album', 'artist']) kvSet(`sync.snap.${k}`, []);
  kvSet('sync.last', 0);
  const s = settings();
  configureClient({ cookie: '', lang: s.language, location: s.location });
}

export const hasCookie = async () => !!(await SecureStore.getItemAsync(KEY));
