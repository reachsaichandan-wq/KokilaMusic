import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, Share, View, useWindowDimensions } from 'react-native';

import { Description, PosterDetail } from '@/components/detail';
import { openActions, ShelfView } from '@/components/media';
import { Text } from '@/components/text';
import { ErrorView, Icon, IconButton, Loading, SongRow } from '@/components/ui';
import { C } from '@/constants/theme';
import { isSaved } from '@/lib/db';
import { useLoad } from '@/lib/hooks';
import { playQueue, playRadio } from '@/lib/player';
import { toggleSavedSynced } from '@/lib/sync';
import { artist } from '@/lib/yt/client';

import { tr } from '@/lib/i18n';
import { openPage } from '@/lib/tab-chrome';
type Artist = Awaited<ReturnType<typeof artist>>;

// Shelves with a "more" page (Albums, Singles, Videos…) become tabs of the discography screen.
const openDiscography = (a: Artist, start: string) => {
  const tabs = a.shelves.filter((s) => s.browseId).map((s) => ({ title: s.title, browseId: s.browseId!, params: s.params }));
  openPage({ pathname: '/discography', params: { artist: a.title, tabs: JSON.stringify(tabs), start } });
};

/** Round outlined button of the artist action row. */
function Ring({ icon, label, onPress, size = 52, filled }: { icon: string; label: string; onPress: () => void; size?: number; filled?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', borderWidth: filled ? 0 : 1.5, borderColor: 'rgba(255,255,255,.45)', backgroundColor: filled ? C.rose : 'rgba(0,0,0,.18)' }, pressed && { transform: [{ scale: 0.92 }] }]}>
      <Icon name={icon} size={filled ? 28 : 21} color="#fff" />
    </Pressable>
  );
}

export default function ArtistScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { width } = useWindowDimensions();
  const { data: a, error: err, reload: load } = useLoad<Artist>(() => artist(id), [id]);
  const [saved, setSaved] = useState(isSaved(id));
  const hero = Math.round(width * 1.08);

  const follow = () => a && setSaved(toggleSavedSynced({ id, kind: 'artist', title: a.title, subtitle: a.subscribers, thumb: a.thumb ?? '' }));
  const more = () =>
    a &&
    Alert.alert(a.title, undefined, [
      ...(a.shelves.some((s) => s.browseId) ? [{ text: tr('Discography'), onPress: () => openDiscography(a, a.shelves.find((s) => s.browseId)!.title) }] : []),
      { text: tr('Share'), onPress: () => Share.share({ message: `${a.title} https://music.youtube.com/channel/${id}` }) },
      { text: tr('Cancel'), style: 'cancel' as const },
    ]);

  return (
    <PosterDetail
      thumb={a?.thumb}
      hero={hero}
      overlap={a ? 120 : 0}
      actions={a ? <IconButton glass={false} name="ellipsis" label={tr('More: discography, share')} onPress={more} /> : null}>
      {err ? <ErrorView error={err} retry={load} /> : !a ? <Loading /> : (
        <View>
          {/* name over the bottom of the photo */}
          <View style={{ alignItems: 'center', paddingHorizontal: 20 }}>
            <Text
              accessibilityRole="header"
              style={{ color: '#fff', fontSize: 64, fontStyle: 'italic', fontWeight: '800', fontFamily: 'serif', letterSpacing: -1.5, textAlign: 'center', textShadowColor: 'rgba(0,0,0,.45)', textShadowRadius: 18, textShadowOffset: { width: 0, height: 4 } }}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.4}>
              {a.title}
            </Text>
            {a.subscribers ? <Text style={{ color: 'rgba(255,255,255,.85)', fontSize: 14, fontWeight: '600', marginTop: 2 }}>{tr('{subscribers} subscribers', { subscribers: a.subscribers })}</Text> : null}
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 22, marginTop: 20 }}>
            <Ring icon="dot.radiowaves.left.and.right" label={tr('Start radio')} onPress={() => a.tracks[0] && playRadio(a.tracks[0])} />
            <Ring filled size={70} icon="shuffle" label={tr('Shuffle play')} onPress={() => a.tracks.length && playQueue(a.tracks, 0, a.title, { shuffle: true })} />
            <Ring icon={saved ? 'person.badge.checkmark' : 'person.badge.plus'} label={saved ? tr('Following') : tr('Follow')} onPress={follow} />
          </View>

          {a.tracks.length ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, marginTop: 28, marginBottom: 4 }}>
              <Text style={{ flex: 1, color: C.text, fontSize: 20, fontWeight: '800' }}>{tr('Popular')}</Text>
              {a.meta?.songsBrowseId ? (
                <Pressable onPress={() => openPage({ pathname: '/playlist/[id]', params: { id: a.meta!.songsBrowseId!.replace(/^VL/, '') } })} accessibilityRole="button" accessibilityLabel={tr('All songs')} hitSlop={8}>
                  <Text style={{ color: C.text2, fontSize: 13, fontWeight: '600' }}>{tr('More')}</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
          {a.tracks.map((t, i) => <SongRow key={t.id} track={t} onPress={() => playQueue(a.tracks, i, a.title)} onMore={() => openActions(t)} />)}
          {a.shelves.map((sh, i) => (
            <ShelfView key={sh.title + i} shelf={sh} onMore={sh.browseId ? () => openDiscography(a, sh.title) : undefined} />
          ))}
          <Description text={a.description} />
        </View>
      )}
    </PosterDetail>
  );
}
