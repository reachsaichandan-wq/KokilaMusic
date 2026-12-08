import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { openActions, openPlaylistPicker, TrackActionsHost } from '@/components/media';
import { AuroraPlayer } from '@/components/player-aurora';
import { DragToMini, useDock } from '@/components/player-drag';
import { PosterPlayer } from '@/components/player-poster';
import { YtmPlayer } from '@/components/player-ytm';
import { compact, usePlayerModel, waveBars, type PlayerModel } from '@/components/player-model';
import { Scrubber, useTrack } from '@/components/scrubber';
import { Text } from '@/components/text';
import { Art, Glass, Icon, IconButton } from '@/components/ui';
import { C } from '@/constants/theme';
import { next, previous, seek, setVolume, toggleShuffle, togglePlay, usePlayer } from '@/lib/player';
import { useSettings } from '@/lib/settings';
import { artistNames, fmtTime } from '@/lib/types';
import { describeStream } from '@/lib/yt/client';


import { tr } from '@/lib/i18n';
/** Now Playing. The layout follows Settings → Appearance → Now playing style. */
export default function Player() {
  const m = usePlayerModel();
  const style = useSettings((s) => s.playerStyle);
  if (!m.cur) {
    return (
      <View style={{ flex: 1, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: C.text2 }}>{tr('Nothing playing')}</Text>
      </View>
    );
  }
  return (
    <>
      <DragToMini><Style m={m} style={style} /></DragToMini>
      {/* The song menu has to open from this screen: it is a modal over the app. */}
      <TrackActionsHost />
    </>
  );
}

function Style({ m, style }: { m: PlayerModel; style: string }) {
  switch (style) {
    case 'expressive':
      return <Expressive m={m} />;
    case 'waveform':
      return <Waveform m={m} />;

    case 'classic':
      return <GlassStyle m={m} classic />;
    case 'glass':
      return <PosterPlayer m={m} />;
    case 'aurora':
      return <AuroraPlayer m={m} />;
    case 'spotify':
      return <SpotifyStyle m={m} />;
    default:
      return <YtmPlayer m={m} />;
  }
}

/* ---------- shared pieces ---------- */

function Backdrop({ uri, opacity = 0.55, solid }: { uri?: string; opacity?: number; solid?: boolean }) {
  const blur = useSettings((s) => s.blurBackground);
  return (
    <>
      {!solid && blur && uri ? <Image source={{ uri }} blurRadius={60} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity }} contentFit="cover" /> : null}
      <LinearGradient colors={solid ? [C.ink2, C.ink] : ['rgba(6,6,10,.25)', 'rgba(6,6,10,.75)', C.ink]} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
    </>
  );
}

function Header({ m, from = tr('PLAYING FROM'), center = true }: { m: PlayerModel; from?: string; center?: boolean }) {
  const dock = useDock();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <IconButton name="chevron.down" label={tr('Close player')} onPress={dock.dismiss} />
      <View style={{ flex: 1, alignItems: center ? 'center' : 'flex-start' }}>
        {center ? (
          <>
            <Text style={{ color: C.text2, fontSize: 11, fontWeight: '700', letterSpacing: 1 }}>{from}</Text>
            <Text style={{ color: C.text, fontSize: 14, fontWeight: '700' }} numberOfLines={1}>{m.p.queueTitle || tr('Queue')}</Text>
          </>
        ) : null}
      </View>
      <IconButton name="ellipsis" label={tr('More actions')} onPress={() => m.cur && openActions(m.cur)} />
    </View>
  );
}

function TitleRow({ m, size = 24 }: { m: PlayerModel; size?: number }) {
  const cur = m.cur!;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: C.text, fontSize: size, fontWeight: '800', letterSpacing: -0.4 }} numberOfLines={1}>{cur.title}</Text>
        <Pressable onPress={() => m.openArtist(cur)} accessibilityRole="link">
          <Text style={{ color: C.text2, fontSize: 17, marginTop: 2 }} numberOfLines={1}>{artistNames(cur.artists)}</Text>
        </Pressable>
      </View>
      <IconButton name={m.liked ? 'heart.fill' : 'heart'} color={m.liked ? C.rose : C.text} label={tr('Favorite')} onPress={m.like} />
    </View>
  );
}

function PlayButton({ m, size = 78, light = true }: { m: PlayerModel; size?: number; light?: boolean }) {
  return (
    <Pressable onPress={togglePlay} accessibilityRole="button" accessibilityLabel={m.p.playing ? tr('Pause') : tr('Play')}>
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: light ? C.text : C.rose, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={m.p.buffering ? 'hourglass' : m.p.playing ? 'pause.fill' : 'play.fill'} size={size * 0.44} color={light ? C.ink : '#fff'} />
      </View>
    </Pressable>
  );
}

function Transport({ m, full = true, size = 78 }: { m: PlayerModel; full?: boolean; size?: number }) {
  const p = m.p;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: full ? 'space-between' : 'center', gap: full ? 0 : 34 }}>
      {full ? <IconButton glass={false} name="shuffle" color={p.shuffle ? C.rose : C.text2} label={p.shuffle ? tr('Shuffle, on') : tr('Shuffle, off')} onPress={toggleShuffle} /> : null}
      <IconButton glass={false} name="backward.fill" size={30} label={tr('Previous')} onPress={previous} />
      <PlayButton m={m} size={size} />
      <IconButton glass={false} name="forward.fill" size={30} label={tr('Next')} onPress={next} />
      {full ? <IconButton glass={false} name={p.repeat === 'one' ? 'repeat.1' : 'repeat'} color={p.repeat === 'off' ? C.text2 : C.rose} label={tr('Repeat, {repeat}', { repeat: p.repeat })} onPress={m.cycleRepeat} /> : null}
    </View>
  );
}

function Meta({ m }: { m: PlayerModel }) {
  const p = m.p;
  return (
    <>
      {p.error ? <Text style={{ color: C.danger, textAlign: 'center', marginTop: 10 }}>{p.error}</Text> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 14, marginTop: 18, flexWrap: 'wrap' }}>
        {p.stream ? <Text style={{ color: C.text3, fontSize: 12 }}>{describeStream(p.stream)}</Text> : null}
        {m.rating ? <Text style={{ color: C.text3, fontSize: 12 }}>👍 {compact(m.rating.likes)} · 👎 {compact(m.rating.dislikes)}</Text> : null}
        {p.segments.length ? <Text style={{ color: C.mint, fontSize: 12 }}>{tr('SponsorBlock · {length}', { length: p.segments.length })}</Text> : null}
      </View>
    </>
  );
}

function Action({ icon, label, onPress, color = C.text }: { icon: string; label: string; onPress: () => void; color?: string }) {
  return (
    <Pressable onPress={onPress} style={{ alignItems: 'center', gap: 6, width: 60 }} accessibilityRole="button" accessibilityLabel={label}>
      <Icon name={icon} size={22} color={color} />
      <Text style={{ color: C.text2, fontSize: 11 }} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

function Actions({ m }: { m: PlayerModel }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
      <Action icon="list.bullet" label={tr('Queue')} onPress={() => router.push('/queue')} />
      <Action icon="quote.bubble" label={tr('Lyrics')} onPress={() => router.push('/lyrics')} />
      <Action icon={m.p.sleepAt ? 'moon.fill' : 'moon'} label={m.sleepLabel} onPress={() => router.push('/sleep')} />
      <Action icon={m.dl != null ? 'arrow.down.circle.dotted' : m.downloaded ? 'checkmark.circle.fill' : 'arrow.down.circle'} label={m.dl != null ? `${Math.round(m.dl * 100)}%` : m.downloaded ? tr('Saved') : tr('Save')} onPress={m.save} />
      <Action icon="square.and.arrow.up" label={tr('Share')} onPress={() => m.share(m.cur!)} />
    </View>
  );
}

function LyricsCard({ m, title = 'LYRICS', lines = 2 }: { m: PlayerModel; title?: string; lines?: number }) {
  if (!m.lyricPreview.length) return null;
  return (
    <Pressable onPress={() => router.push('/lyrics')} accessibilityRole="button" accessibilityLabel={tr('Open lyrics')}>
      <Glass style={{ borderRadius: 22, padding: 18 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
          <Text style={{ color: C.text2, fontSize: 12, fontWeight: '700', letterSpacing: 0.6 }}>{title}</Text>
          <Text style={{ color: C.text2, fontSize: 12, fontWeight: '700' }}>{tr('Expand')}</Text>
        </View>
        {m.lyricPreview.slice(0, lines).map((l, i) => (
          <Text key={i} style={{ color: i === 0 ? C.text : C.text2, fontSize: 20, fontWeight: '800', marginTop: 4 }}>{l.text}</Text>
        ))}
      </Glass>
    </Pressable>
  );
}

function Screen({ children, m, solid, opacity }: { children: ReactNode; m: PlayerModel; solid?: boolean; opacity?: number }) {
  const dock = useDock();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: C.ink }}>
      <Backdrop uri={m.cur?.thumb} solid={solid} opacity={opacity} />
      <ScrollView onScroll={dock.onScroll} scrollEventThrottle={16} contentContainerStyle={{ paddingTop: insets.top + 6, paddingBottom: insets.bottom + 30, paddingHorizontal: 24 }}>{children}</ScrollView>
    </View>
  );
}

/* ---------- Glass (default) and Classic: NowPlaying.dc.html ---------- */

/** Asks Google's image CDN for a large square; video thumbnails get the max-res frame. */
const hiRes = (u?: string) =>
  !u ? u : /=w\d+-h\d+/.test(u) ? u.replace(/=w\d+-h\d+[^&?]*/, '=w1080-h1080-l90-rj') : u.replace(/\/(hq|mq|sd)default\.jpg/, '/hq720.jpg');

function VolumeBar() {
  const vol = usePlayer((s) => s.volume);
  const t = useTrack();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Icon name="speaker.fill" size={14} color={C.text2} />
      <View
        onLayout={(e) => t.measure(e.currentTarget)}
        style={{ flex: 1, height: 28, justifyContent: 'center' }}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => { t.measure(e.currentTarget); setVolume(t.frac(e.nativeEvent.pageX)); }}
        onResponderMove={(e) => setVolume(t.frac(e.nativeEvent.pageX))}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={tr('Volume')}
        accessibilityValue={{ min: 0, max: 100, now: Math.round(vol * 100) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => setVolume(vol + (e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1))}>
        <View style={{ height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,.2)', overflow: 'hidden' }}>
          <View style={{ height: '100%', width: `${vol * 100}%`, backgroundColor: C.text }} />
        </View>
      </View>
      <Icon name="speaker.wave.2.fill" size={16} color={C.text2} />
    </View>
  );
}

function ToolBar({ m }: { m: PlayerModel }) {
  const cur = m.cur!;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }} accessibilityLabel={tr('Player tools')}>
      <IconButton name="quote.bubble" label={tr('Lyrics')} onPress={() => router.push('/lyrics')} />
      <Glass style={{ flexDirection: 'row', borderRadius: 24, paddingHorizontal: 6, height: 48, alignItems: 'center', gap: 4 }}>
        <IconButton glass={false} name="headphones" label={tr('Sound and output')} onPress={() => router.push('/settings/playback')} />
        <IconButton glass={false} name="person.2" label={tr('Listen Together')} onPress={() => router.push('/together')} />
        <IconButton glass={false} name="text.bubble" label={tr('Comments')} onPress={() => router.push({ pathname: '/comments', params: { id: cur.id } })} />
      </Glass>
      <IconButton name="list.bullet" label={tr('Up next')} onPress={() => router.push('/queue')} />
    </View>
  );
}

function GlassStyle({ m, classic }: { m: PlayerModel; classic?: boolean }) {
  const dock = useDock();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const cur = m.cur!;
  const art = Math.min(width - 48, 380, height * 0.42);
  // NowPlaying.dc.html: the poster fills the top edge to edge, under the header, and fades into the controls.
  const poster = Math.min(width * 1.12, height * 0.6);
  const bleed = !classic;
  const [line, sub] = m.lyricPreview;
  return (
    <View style={{ flex: 1, backgroundColor: C.ink }}>
      <Backdrop uri={cur.thumb} solid={classic} opacity={0.75} />
      <ScrollView onScroll={dock.onScroll} scrollEventThrottle={16} contentContainerStyle={{ paddingBottom: insets.bottom + 20, minHeight: height }}>
        {bleed ? (
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: poster }}>
            <Image source={{ uri: hiRes(cur.thumb) }} placeholder={{ uri: cur.thumb }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={250} />
            <LinearGradient colors={['rgba(6,6,10,.35)', 'rgba(6,6,10,0)', 'rgba(6,6,10,0)', 'rgba(6,6,10,.55)', 'rgba(6,6,10,.92)']} locations={[0, 0.18, 0.6, 0.85, 1]} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: insets.top + 6, paddingHorizontal: 24 }}>
          <IconButton name="chevron.down" label={tr('Close player')} onPress={dock.dismiss} />
          <Text style={{ color: C.text2, fontSize: 12, fontWeight: '800', letterSpacing: 1 }} numberOfLines={1}>{tr('NOW PLAYING')}</Text>
          <IconButton name="ellipsis" label={tr('More actions: sleep timer, share, download')} onPress={() => openActions(cur)} />
        </View>

        {bleed ? (
          <View style={{ height: Math.max(0, poster - insets.top - 6 - 44 - 96) }} />
        ) : (
          <View style={{ alignItems: 'center', marginTop: 22 }}>
            <Art uri={cur.thumb} size={art} radius={6} style={{ boxShadow: '0 20px 40px rgba(0,0,0,.5)' }} />
          </View>
        )}

        <View style={{ paddingHorizontal: 24, flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 24 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: C.text, fontSize: 24, fontWeight: '800', letterSpacing: -0.4 }} numberOfLines={1}>{cur.title}</Text>
            <Pressable onPress={() => m.openArtist(cur)} accessibilityRole="link">
              <Text style={{ color: C.text2, fontSize: 17, marginTop: 2 }} numberOfLines={1}>{artistNames(cur.artists)}</Text>
            </Pressable>
          </View>
          <IconButton name="plus" label={tr('Add to playlist')} onPress={() => openPlaylistPicker([cur])} />
          <IconButton name={m.liked ? 'heart.fill' : 'heart'} color={m.liked ? C.rose : C.text} label={tr('Favorite')} onPress={m.like} />
        </View>

        {line ? (
          <Pressable onPress={() => router.push('/lyrics')} style={{ marginTop: 14 }} accessibilityRole="button" accessibilityLabel={tr('Lyrics: {text}. Open lyrics', { text: line.text })}>
            <Text style={{ color: C.text, fontSize: 17, fontWeight: '700' }} numberOfLines={1}>{line.text}</Text>
            {sub ? <Text style={{ color: C.text2, fontSize: 14, marginTop: 2 }} numberOfLines={1}>{sub.text}</Text> : null}
          </Pressable>
        ) : null}

        <View style={{ marginTop: 14 }}>
          <Scrubber position={m.p.position} duration={m.duration} segments={m.p.segments} onSeek={seek} center={m.p.stream ? describeStream(m.p.stream) : undefined} />
        </View>
        {m.p.error ? <Text style={{ color: C.danger, textAlign: 'center', marginTop: 6 }}>{m.p.error}</Text> : null}

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 }}>
          <IconButton glass={false} name="shuffle" color={m.p.shuffle ? C.rose : C.text3} label={m.p.shuffle ? tr('Shuffle, on') : tr('Shuffle, off')} onPress={toggleShuffle} />
          <IconButton glass={false} name="backward.fill" size={32} label={tr('Previous')} onPress={previous} />
          <PlayButton m={m} size={76} />
          <IconButton glass={false} name="forward.fill" size={32} label={tr('Next')} onPress={next} />
          <IconButton glass={false} name={m.p.repeat === 'one' ? 'repeat.1' : 'repeat'} color={m.p.repeat === 'off' ? C.text3 : C.rose} label={tr('Repeat, {repeat}', { repeat: m.p.repeat })} onPress={m.cycleRepeat} />
        </View>

        <View style={{ marginTop: 14 }}><VolumeBar /></View>
        <View style={{ flex: 1, minHeight: 16 }} />
        <ToolBar m={m} />
        </View>
      </ScrollView>
    </View>
  );
}

/* ---------- Expressive (PlayerExpressive.dc.html) ---------- */

function Expressive({ m }: { m: PlayerModel }) {
  const { width } = useWindowDimensions();
  const art = Math.min(width - 64, 340);
  return (
    <Screen m={m} opacity={0.75}>
      <Header m={m} from={tr('Playing from')} />
      <View style={{ alignItems: 'center', marginTop: 30 }}>
        <Art uri={m.cur!.thumb} size={art} round style={{ boxShadow: '0 24px 60px rgba(0,0,0,.55)' }} />
      </View>
      <View style={{ marginTop: 30 }}><TitleRow m={m} size={28} /></View>
      <View style={{ marginTop: 18 }}>
        <Scrubber position={m.p.position} duration={m.duration} segments={m.p.segments} onSeek={seek} />
      </View>
      <View style={{ marginTop: 14 }}><Transport m={m} full={false} size={92} /></View>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 26 }}>
        <Pressable style={{ flex: 1 }} onPress={() => router.push('/lyrics')} accessibilityRole="button">
          <Glass style={{ borderRadius: 22, padding: 14, gap: 4, minHeight: 74 }}>
            <Text style={{ color: C.roseSoft, fontSize: 11, fontWeight: '800', letterSpacing: 0.8 }}>{tr('LYRICS')}</Text>
            <Text style={{ color: C.text, fontSize: 14, fontWeight: '600' }} numberOfLines={2}>{m.lyricPreview[0]?.text || tr('Open lyrics')}</Text>
          </Glass>
        </Pressable>
        <Pressable style={{ flex: 1 }} onPress={() => router.push('/queue')} accessibilityRole="button">
          <Glass style={{ borderRadius: 22, padding: 14, gap: 4, minHeight: 74 }}>
            <Text style={{ color: C.roseSoft, fontSize: 11, fontWeight: '800', letterSpacing: 0.8 }}>{tr('UP NEXT')}</Text>
            <Text style={{ color: C.text, fontSize: 14, fontWeight: '600' }} numberOfLines={2}>{m.upNext?.title || tr('End of queue')}</Text>
          </Glass>
        </Pressable>
      </View>
      <View style={{ marginTop: 20 }}><Actions m={m} /></View>
      <Meta m={m} />
    </Screen>
  );
}

/* ---------- Waveform (PlayerSoundCloud.dc.html) ---------- */

function WaveScrubber({ m }: { m: PlayerModel }) {
  const t = useTrack();
  const [drag, setDrag] = useState<number | null>(null);
  const bars = waveBars(m.cur!.id);
  const pos = drag ?? m.p.position;
  const pct = m.duration > 0 ? Math.min(1, pos / m.duration) : 0;
  const at = (x: number) => t.frac(x) * m.duration;
  return (
    <View>
      <View
        onLayout={(e) => t.measure(e.currentTarget)}
        onStartShouldSetResponder={() => m.duration > 0}
        onMoveShouldSetResponder={() => m.duration > 0}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => { t.measure(e.currentTarget); setDrag(at(e.nativeEvent.pageX)); }}
        onResponderMove={(e) => setDrag(at(e.nativeEvent.pageX))}
        onResponderRelease={(e) => { seek(at(e.nativeEvent.pageX)); setDrag(null); }}
        onResponderTerminate={() => setDrag(null)}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={tr('Seek, waveform')}
        accessibilityValue={{ text: tr('{n} of {n2}', { n: fmtTime(pos), n2: fmtTime(m.duration) }) }}
        style={{ height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        {bars.map((h, i) => (
          <View key={i} pointerEvents="none" style={{ width: 3, height: h, borderRadius: 2, backgroundColor: i / bars.length < pct ? C.rose : 'rgba(255,255,255,.32)' }} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
        <Text style={{ color: C.text2, fontSize: 12, fontVariant: ['tabular-nums'] }}>{fmtTime(pos)}</Text>
        <Text style={{ color: C.text2, fontSize: 12, fontVariant: ['tabular-nums'] }}>{fmtTime(m.duration)}</Text>
      </View>
    </View>
  );
}

function Waveform({ m }: { m: PlayerModel }) {
  const { width } = useWindowDimensions();
  const cur = m.cur!;
  return (
    <Screen m={m} opacity={0.8}>
      <Header m={m} center={false} />
      <View style={{ marginTop: 18, alignItems: 'flex-start', gap: 6 }}>
        <View style={{ backgroundColor: 'rgba(0,0,0,.65)', paddingHorizontal: 10, paddingVertical: 4 }}>
          <Text style={{ color: C.text, fontSize: 24, fontWeight: '800' }} numberOfLines={2}>{cur.title}</Text>
        </View>
        <Pressable onPress={() => m.openArtist(cur)} style={{ backgroundColor: 'rgba(0,0,0,.65)', paddingHorizontal: 10, paddingVertical: 3 }}>
          <Text style={{ color: C.text2, fontSize: 15, fontWeight: '600' }}>{artistNames(cur.artists)}</Text>
        </Pressable>
      </View>
      <View style={{ marginTop: 22, alignItems: 'center' }}>
        <Art uri={cur.thumb} size={Math.min(width - 48, 360)} radius={4} />
      </View>
      <View style={{ marginTop: 18 }}><WaveScrubber m={m} /></View>
      <View style={{ marginTop: 18 }}><Transport m={m} full={false} size={78} /></View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-around', marginTop: 22 }}>
        <Action icon={m.liked ? 'heart.fill' : 'heart'} color={m.liked ? C.rose : C.text} label={tr('Like')} onPress={m.like} />
        <Action icon="text.bubble" label={tr('Comments')} onPress={() => router.push({ pathname: '/comments', params: { id: cur.id } })} />
        <Action icon="square.and.arrow.up" label={tr('Share')} onPress={() => m.share(cur)} />
        <Action icon="list.bullet" label={tr('Up next')} onPress={() => router.push('/queue')} />
      </View>
      <Meta m={m} />
    </Screen>
  );
}

/* ---------- Spotify-style (PlayerSpotify.dc.html) ---------- */

function SpotifyStyle({ m }: { m: PlayerModel }) {
  const { width } = useWindowDimensions();
  return (
    <Screen m={m} opacity={0.7}>
      <Header m={m} from={tr('PLAYING FROM PLAYLIST')} />
      <View style={{ alignItems: 'center', marginTop: 34 }}>
        <Art uri={m.cur!.thumb} size={Math.min(width - 48, 380)} radius={8} />
      </View>
      <View style={{ marginTop: 34 }}><TitleRow m={m} size={22} /></View>
      <View style={{ marginTop: 14 }}>
        <Scrubber position={m.p.position} duration={m.duration} segments={m.p.segments} onSeek={seek} />
      </View>
      <View style={{ marginTop: 8 }}><Transport m={m} size={66} /></View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16 }}>
        <Pressable onPress={() => router.push('/sleep')} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} accessibilityRole="button">
          <Icon name={m.p.sleepAt ? 'moon.fill' : 'moon'} size={16} color={C.mint} />
          <Text style={{ color: C.mint, fontSize: 13, fontWeight: '700' }}>{m.p.sleepAt ? tr('Sleep in {sleepLabel}', { sleepLabel: m.sleepLabel }) : tr('This phone')}</Text>
        </Pressable>
        <View style={{ flexDirection: 'row', gap: 4 }}>
          <IconButton glass={false} name="square.and.arrow.up" label={tr('Share')} onPress={() => m.share(m.cur!)} />
          <IconButton glass={false} name="list.bullet" label={tr('Up next')} onPress={() => router.push('/queue')} />
        </View>
      </View>
      <View style={{ marginTop: 18 }}><LyricsCard m={m} title={tr('Lyrics')} lines={3} /></View>
      <Meta m={m} />
    </Screen>
  );
}
