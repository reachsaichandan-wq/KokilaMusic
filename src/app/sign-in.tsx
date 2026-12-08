import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Linking, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text, TextInput } from '@/components/text';
import { WebView } from 'react-native-webview';

import { Button, Icon, IconButton, Row } from '@/components/ui';
import { C } from '@/constants/theme';
import { holdAnalytics } from '@/lib/analytics';
import { hasCookie, saveCookie } from '@/lib/account';
import { clearWebSession, cookieManager } from '@/lib/cookies';
import { accountInfo } from '@/lib/yt/client';

import { tr } from '@/lib/i18n';
const LOGIN = 'https://accounts.google.com/ServiceLogin?ltmpl=music&service=youtube&passive=true&continue=https%3A%2F%2Fmusic.youtube.com%2F';
const YTM = 'https://music.youtube.com';
// The sign-in page may only move between Google's own sign-in and YouTube hosts; anything else
// (help links, ads, third-party sites) opens in the system browser, outside this cookie jar.
const ALLOWED = /^(?:[a-z0-9-]+\.)*(?:google\.[a-z.]{2,6}|youtube\.com|gstatic\.com|googleusercontent\.com|ggpht\.com|googleapis\.com|recaptcha\.net)$/i;
const isYouTube = (url: string) => {
  try {
    return /(^|\.)youtube\.com$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
};
const allowed = (url: string) => {
  if (url === 'about:blank') return true;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && ALLOWED.test(u.hostname);
  } catch {
    return false;
  }
};

/**
 * Google sign-in inside a WebView. The password goes to Google only; this screen never sees it.
 * After Google redirects back to music.youtube.com, the session cookies are read from
 * the WebKit store and kept in the Keychain (SecureStore).
 */
const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function SignIn() {
  useEffect(() => holdAnalytics(), []); // no recordings of account screens
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const insets = useSafeAreaInsets();
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const native = cookieManager();
  const [manual, setManual] = useState(!native || mode === 'paste');
  const [paste, setPaste] = useState('');
  const done = useRef(false);
  const web = useRef<ComponentRef<typeof WebView>>(null);
  /** youtube.com addresses we cancelled and are now loading from script (see onShouldStartLoadWithRequest). */
  const reissued = useRef(new Set<string>());
  // Signed out: clear any web session left behind (also by older versions' sign-out, which missed
  // a cookie store) before the page loads, so Google shows its account picker, not the old account.
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    let alive = true;
    (async () => {
      if (!(await hasCookie())) await clearWebSession();
      if (alive) setFresh(true);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const finish = async (cookie: string) => {
    if (done.current) return;
    if (!/SAPISID=/.test(cookie)) return;
    done.current = true;
    setBusy(true);
    try {
      await saveCookie(cookie);
      const me = await accountInfo().catch(() => null);
      await saveCookie(cookie, me?.name || 'Signed in', me?.thumb || '');
      close();
    } catch (e) {
      done.current = false;
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  /** Times this page was sent back to Google's passive sign-in (see onNav); capped so it can't loop. */
  const nudges = useRef(0);
  const nudging = useRef(false);

  const onNav = async (url: string) => {
    if (!native || done.current) return;
    let host = '';
    try {
      host = new URL(url).hostname;
    } catch {
      return;
    }
    if (host === 'accounts.google.com') nudging.current = false; // the nudge arrived
    const onYtm = url.startsWith(YTM);
    // Some flows (account recovery, security check-up, "update password") finish on Google's account
    // page, and its Continue opens music.youtube.com still signed out: Google has the session but
    // YouTube never got its cookies, so the user had to find YouTube Music's own Sign in button.
    if (!onYtm && host !== 'myaccount.google.com') return;
    try {
      if (onYtm) {
        const header = await native.getCookieHeader(YTM, { iosCookieStore: 'webKit' });
        if (/SAPISID=/.test(header)) return await finish(header);
      }
      if (nudging.current || nudges.current >= 3) return;
      // Signed in to Google but not to YouTube: the passive ServiceLogin hands the Google session to
      // YouTube without showing anything and comes back to music.youtube.com, where it is captured.
      const google = await native.getCookieHeader('https://accounts.google.com', { iosCookieStore: 'webKit' });
      if (!/(?:^|;\s*)(?:__Secure-1PSID|SID)=/.test(google)) return;
      nudges.current += 1;
      nudging.current = true;
      web.current?.injectJavaScript(`window.location.replace(${JSON.stringify(LOGIN)}); true;`);
    } catch (e) {
      setErr(`Could not read the session: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.ink, paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12, gap: 12 }}>
        <IconButton name="xmark" label={tr('Close')} onPress={() => close()} />
        <Text accessibilityRole="header" style={{ color: C.text, fontWeight: '800', fontSize: 22, letterSpacing: -0.4, flex: 1 }} numberOfLines={1}>{tr('Sign in to YouTube')}</Text>
        {native && manual ? <Button kind="glass" label={tr('Web')} onPress={() => setManual(false)} /> : null}
      </View>
      {err ? <Text style={{ color: C.danger, paddingHorizontal: 16, paddingBottom: 8 }}>{err}</Text> : null}
      {manual ? (
        <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
          <Text style={{ color: C.text2, fontSize: 14, lineHeight: 20 }}>
            {native ? '' : tr('Web sign-in needs this app’s own build (not Expo Go).') + ' '}
            {tr('On a computer signed in to music.youtube.com, copy the Cookie request header (it must include SAPISID) and paste it here. Signing in is optional; everything else works without it.')}
          </Text>
          <TextInput value={paste} onChangeText={setPaste} multiline placeholder={tr('SID=…; HSID=…; SAPISID=…')} placeholderTextColor={C.text3} autoCapitalize="none" autoCorrect={false} style={{ color: C.text, minHeight: 140, backgroundColor: C.card, borderRadius: 14, padding: 12, fontFamily: MONO, textAlignVertical: 'top' }} accessibilityLabel={tr('Cookie')} />
          <Button label={tr('Use this cookie')} onPress={() => finish(paste.trim())} disabled={!/SAPISID=/.test(paste)} />
        </ScrollView>
      ) : (
        <View style={{ flex: 1, paddingHorizontal: 16, paddingBottom: Math.max(16, insets.bottom) }}>
          <View style={st.frame}>
            <View style={st.frameBar}>
              <Icon name="lock.fill" size={14} color={C.text2} />
              <Text numberOfLines={1} style={{ color: C.text2, fontSize: 13, fontWeight: '600', flexShrink: 1 }}>{tr('Secure sign-in page · opened inside the app')}</Text>
            </View>
            {fresh ? <WebView
              ref={web}
              source={{ uri: LOGIN }}
              sharedCookiesEnabled
              thirdPartyCookiesEnabled
              incognito={false}
              onNavigationStateChange={(s) => onNav(s.url)}
              originWhitelist={['https://*']}
              onShouldStartLoadWithRequest={(r) => {
                if (r.isTopFrame === false) return true;
                // Any jump to youtube.com that comes from a tap, including the redirects after one (such as
                // "Continue" on Google's security check-up), is a universal link: iOS hands it to the
                // installed YouTube / YouTube Music app and the sign-in never finishes here. iOS never does
                // that for a page load started from script, so cancel it and load the same address that way.
                if (Platform.OS === 'ios' && isYouTube(r.url)) {
                  if (reissued.current.delete(r.url)) return true;
                  reissued.current.add(r.url);
                  web.current?.injectJavaScript(`window.location.replace(${JSON.stringify(r.url)}); true;`);
                  return false;
                }
                if (allowed(r.url)) return true;
                if (/^https?:/i.test(r.url)) Linking.openURL(r.url).catch(() => {});
                return false;
              }}
              setSupportMultipleWindows={false}
              style={{ flex: 1, backgroundColor: '#fff' }}
              startInLoadingState
              renderLoading={() => <View style={[StyleSheet.absoluteFill, { backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' }]}><ActivityIndicator color={C.roseSoft} /></View>}
            /> : <View style={{ flex: 1, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={C.roseSoft} /></View>}
          </View>
          <Text style={{ color: C.text2, fontSize: 13, lineHeight: 19, marginTop: 12, paddingHorizontal: 4 }}>
            {tr('You sign in on YouTube\'s own page. KokilaMusic never sees your password; it keeps only the session on this device.')}
          </Text>
          <View style={[st.frame, { flex: 0, marginTop: 12 }]}>
            <Row first icon="desktopcomputer" title={tr('Send sign-ins from desktop')} sub={tr('Already signed in on your computer')} onPress={() => setManual(true)} />
            <Row icon="square.and.arrow.down" title={tr('Import from a browser')} sub={tr('Paste the YouTube cookie header')} onPress={() => setManual(true)} />
          </View>
        </View>
      )}
      {busy ? (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,.6)', alignItems: 'center', justifyContent: 'center' }]}>
          <ActivityIndicator color={C.roseSoft} />
          <Text style={{ color: C.text, marginTop: 10 }}>{tr('Finishing sign-in…')}</Text>
        </View>
      ) : null}
    </View>
  );
}

const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });

const st = StyleSheet.create({
  frame: { flex: 1, borderRadius: 22, overflow: 'hidden', backgroundColor: C.card, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,.12)' },
  frameBar: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 40, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,.1)' },
});
