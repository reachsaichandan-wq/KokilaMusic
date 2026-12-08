import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Cap, Note, SettingsPage } from '@/components/settings-page';
import { FieldRow, Group, Row, SwitchRow } from '@/components/ui';
import { signOut } from '@/lib/account';
import { lastfmAuthUrl, lastfmGetSession, lastfmGetToken } from '@/lib/services';
import { holdAnalytics } from '@/lib/analytics';
import { useSettings } from '@/lib/settings';
import { syncLibrary, useSync } from '@/lib/sync';

import { tr } from '@/lib/i18n';
/** Accounts.dc.html: YouTube Music account and connected services (Last.fm). */
export default function Accounts() {
  useEffect(() => holdAnalytics(), []); // no recordings of account screens
  const s = useSettings();
  const set = s.set;
  const [token, setToken] = useState('');
  const [err, setErr] = useState('');
  const sync = useSync();

  const connect = async () => {
    setErr('');
    try {
      const t = await lastfmGetToken();
      setToken(t);
      await WebBrowser.openBrowserAsync(lastfmAuthUrl(t));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  const finish = async () => {
    try {
      const sess = await lastfmGetSession(token);
      set('lastfmSession', sess.key);
      set('lastfmUser', sess.name);
      setToken('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <SettingsPage title={tr('Accounts')}>
      <Cap>{tr('YOUTUBE MUSIC')}</Cap>
      <Group>
        {s.signedInName ? (
          <>
            <Row first lead={<Avatar size={44} ring={false} />} title={s.signedInName} sub={tr('Personalised home, library and likes')} />
            <Row danger icon="rectangle.portrait.and.arrow.right" title={tr('Sign out')} onPress={() => Alert.alert(tr('Sign out?'), tr('Your local library and history stay on this phone.'), [{ text: tr('Cancel'), style: 'cancel' }, { text: tr('Sign out'), style: 'destructive', onPress: () => signOut() }])} />
          </>
        ) : (
          <>
            <Row first icon="person.crop.circle" title={tr('Sign in to YouTube')} sub={tr('Optional. Everything works without an account.')} onPress={() => router.push('/sign-in')} />
            <Row icon="desktopcomputer" title={tr('Paste a sign-in from desktop')} sub={tr('Copy the cookie header from a signed-in browser')} onPress={() => router.push('/sign-in?mode=paste')} />
          </>
        )}
      </Group>

      {s.signedInName ? (
        <>
          <Cap>{tr('YOUTUBE SYNC')}</Cap>
          <Group>
            <Row
              first
              icon="arrow.triangle.2.circlepath"
              title={sync.running ? tr('Syncing {n}…', { n: sync.step?.toLowerCase() ?? '' }) : tr('Sync now')}
              sub={sync.last ? tr('Last synced {toLocaleString}', { toLocaleString: new Date(sync.last).toLocaleString() }) : tr('Not synced yet')}
              onPress={sync.running ? undefined : () => syncLibrary()}
            />
            {sync.counts ? (
              <Row
                icon="music.note.list"
                title={tr('{liked} liked songs · {playlists} playlists', { liked: sync.counts.liked, playlists: sync.counts.playlists })}
                sub={tr('{albums} albums · {artists} artists · {history} in history', { albums: sync.counts.albums, artists: sync.counts.artists, history: sync.counts.history })}
              />
            ) : null}
            {sync.error ? <Row danger icon="exclamationmark.triangle" title={tr('Some parts didn’t sync')} sub={sync.error} /> : null}
          </Group>
          <Note>{tr('Likes, playlists, saved albums and followed artists stay the same here and on YouTube Music. Changes you make on the phone are sent to YouTube right away; changes made elsewhere arrive on the next sync (at start-up, or pull down in Library).')}</Note>
        </>
      ) : null}

      <Cap>{tr('LAST.FM SCROBBLING')}</Cap>
      <Group>
        {s.lastfmSession ? (
          <>
            <Row first icon="checkmark.seal.fill" title={tr('Connected as {lastfmUser}', { lastfmUser: s.lastfmUser })} />
            <SwitchRow title={tr('Scrobbling')} sub={tr('After half the song or 4 minutes')} value={s.lastfmScrobble} onChange={(v) => set('lastfmScrobble', v)} />
            <SwitchRow title={tr('Now playing')} value={s.lastfmNowPlaying} onChange={(v) => set('lastfmNowPlaying', v)} />
            <Row danger title={tr('Disconnect')} onPress={() => { set('lastfmSession', ''); set('lastfmUser', ''); }} />
          </>
        ) : (
          <>
            <FieldRow first title={tr('API key')} value={s.lastfmKey} onChange={(v) => set('lastfmKey', v)} placeholder={tr('From last.fm/api/account/create')} />
            <FieldRow title={tr('Shared secret')} value={s.lastfmSecret} onChange={(v) => set('lastfmSecret', v)} secure />
            <Row title={token ? tr('I approved it, finish') : tr('Connect Last.fm')} icon="link" onPress={token ? finish : connect} />
          </>
        )}
        {err ? <Row title={err} danger /> : null}
      </Group>
      <Note>{tr('Last.fm uses your own free API account, so nothing goes through a KokilaMusic server.')}</Note>
    </SettingsPage>
  );
}
