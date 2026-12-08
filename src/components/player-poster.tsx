import * as Device from 'expo-device';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState } from 'react';
import { Animated, PanResponder, PixelRatio, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { openActions, openPlaylistPicker } from '@/components/media';
import { useDock } from '@/components/player-drag';
import type { PlayerModel } from '@/components/player-model';
import { Scrubber, useTrack } from '@/components/scrubber';
import { Text } from '@/components/text';
import { Art, Icon, IconButton } from '@/components/ui';
import { next, previous, seek, setSpeed, setVolume, toggleShuffle, togglePlay, usePlayer } from '@/lib/player';
import { useSettings } from '@/lib/settings';
import { artistNames } from '@/lib/types';
import { describeStream } from '@/lib/yt/client';


import { tr } from '@/lib/i18n';
/** Asks Google's image CDN for a large square; video thumbnails get the 720p frame. */
export const hiRes = (u?: string) =>
  !u ? u : /=w\d+-h\d+/.test(u) ? u.replace(/=w\d+-h\d+[^&?]*/, '=w1080-h1080-l90-rj') : u.replace(/\/(hq|mq|sd)default\.jpg/, '/hq720.jpg');

const SLICES = 24;
export const SPEEDS = [1, 1.25, 1.5, 2, 0.75];

/**
 * The poster melts into the blurred backdrop. Without a mask view, strips of the same blurred image
 * are stacked with rising opacity; strip edges sit on whole device pixels so no seam lines show.
 */
export function PosterFade({ uri, top, fade, width, height, dim = 0 }: { uri: string; top: number; fade: number; width: number; height: number; dim?: number }) {
  const px = (v: number) => PixelRatio.roundToNearestPixel(v);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {Array.from({ length: SLICES }, (_, i) => {
        const y0 = px(top + (fade * i) / SLICES);
        const y1 = px(top + (fade * (i + 1)) / SLICES);
        const t = (i + 1) / SLICES;
        return (
          <View key={i} style={{ position: 'absolute', left: 0, right: 0, top: y0, height: y1 - y0, overflow: 'hidden', opacity: t * t * (3 - 2 * t) }}>
            <Image source={{ uri }} blurRadius={45} cachePolicy="memory-disk" style={{ position: 'absolute', left: 0, width, top: -y0, height }} contentFit="cover" />
            {dim ? <View style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(0,0,0,${dim})` }]} /> : null}
          </View>
        );
      })}
    </View>
  );
}

export function Chip({ icon, label, onPress, on }: { icon: string; label: string; onPress?: () => void; on?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : 'text'} accessibilityLabel={label} style={({ pressed }) => [s.chip, on && { backgroundColor: 'rgba(255,255,255,.9)' }, pressed && { opacity: 0.7 }]}>
      <Icon name={icon} size={13} color={on ? '#111' : '#fff'} />
      <Text style={{ color: on ? '#111' : '#fff', fontSize: 12, fontWeight: '700' }} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

export function Volume() {
  const vol = usePlayer((x) => x.volume);
  const t = useTrack();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Icon name="speaker.fill" size={14} color="rgba(255,255,255,.8)" />
      <View
        onLayout={(e) => t.measure(e.currentTarget)}
        style={{ flex: 1, height: 26, justifyContent: 'center' }}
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
        <View style={{ height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,.25)' }}>
          <View style={{ height: '100%', width: `${vol * 100}%`, borderRadius: 2, backgroundColor: '#fff' }} />
          <View style={{ position: 'absolute', top: -5, left: `${vol * 100}%`, marginLeft: -7, width: 14, height: 14, borderRadius: 7, backgroundColor: '#fff' }} />
        </View>
      </View>
      <Icon name="speaker.wave.2.fill" size={16} color="rgba(255,255,255,.8)" />
    </View>
  );
}

export function PosterPlayer({ m }: { m: PlayerModel }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const speed = useSettings((x) => x.playbackSpeed);
  const cur = m.cur!;
  const p = m.p;
  const poster = Math.round(height * 0.5);
  const fade = Math.round(poster * 0.42);
  const [line] = m.lyricPreview;
  const device = Device.modelName ?? tr('This phone');

  // Drag the whole player down to close it; swipe the cover sideways to change song.
  const { dismiss } = useDock();
  const [dragX] = useState(() => new Animated.Value(0));
  const [swipe] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderMove: (_, g) => dragX.setValue(g.dx),
      onPanResponderRelease: (_, g) => {
        const go = g.dx < -90 || g.vx < -0.8 ? 1 : g.dx > 90 || g.vx > 0.8 ? -1 : 0;
        if (go) (go > 0 ? next : previous)();
        Animated.spring(dragX, { toValue: 0, useNativeDriver: true, bounciness: 6 }).start();
      },
      onPanResponderTerminate: () => Animated.spring(dragX, { toValue: 0, useNativeDriver: true }).start(),
    }),
  );

  const upNext = m.upNext;
  const nextSpeed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] ?? 1;

  return (
    <View style={{ flex: 1, backgroundColor: '#000', overflow: 'hidden' }}>
      <Image source={{ uri: cur.thumb }} blurRadius={45} cachePolicy="memory-disk" style={{ position: 'absolute', left: 0, top: 0, width, height }} contentFit="cover" />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,.28)' }]} />
      <Animated.View {...swipe.panHandlers} style={{ position: 'absolute', left: 0, top: 0, width, height: poster, transform: [{ translateX: dragX }] }}>
          <Image source={{ uri: hiRes(cur.thumb) }} placeholder={{ uri: cur.thumb }} recyclingKey={cur.id} style={{ width, height: poster }} contentFit="cover" transition={250} accessibilityLabel={tr('Artwork, swipe for next or previous song')} />
      </Animated.View>
      <PosterFade uri={cur.thumb} top={poster - fade} fade={fade} width={width} height={height} dim={0.28} />
      <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,.45)', 'rgba(0,0,0,0)']} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: insets.top + 90 }} />

      <View style={{ flex: 1, paddingTop: insets.top + 4, paddingBottom: insets.bottom + 10 }}>
        {/* header */}
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12 }}>
          <IconButton glass={false} name="chevron.down" size={26} color="#fff" label={tr('Close player')} onPress={dismiss} />
          <View style={{ flex: 1, alignItems: 'center' }}>
            <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,.6)', marginBottom: 6 }} />
            <Text style={[s.shadow, { color: 'rgba(255,255,255,.8)', fontSize: 10, fontWeight: '800', letterSpacing: 1.2 }]}>{tr('PLAYING FROM')}</Text>
            <Text style={[s.shadow, { color: '#fff', fontSize: 13, fontWeight: '700' }]} numberOfLines={1}>{p.queueTitle || tr('Your queue')}</Text>
          </View>
          <IconButton glass={false} name="ellipsis.vertical" size={22} color="#fff" label={tr('More actions')} onPress={() => openActions(cur)} />
        </View>

        <View style={{ flex: 1 }} />

        <View style={{ paddingHorizontal: 22 }}>
          {/* title */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[s.shadow, { color: '#fff', fontSize: 24, fontWeight: '800', letterSpacing: -0.3 }]} numberOfLines={1}>{cur.title}</Text>
              <Pressable onPress={() => m.openArtist(cur)} accessibilityRole="link">
                <Text style={[s.shadow, { color: 'rgba(255,255,255,.8)', fontSize: 16, marginTop: 3 }]} numberOfLines={1}>{artistNames(cur.artists)}</Text>
              </Pressable>
            </View>
            <IconButton glass={false} name="plus.circle" size={26} color="#fff" label={tr('Add to playlist')} onPress={() => openPlaylistPicker([cur])} />
            <IconButton glass={false} name={m.liked ? 'star.fill' : 'star'} size={25} color={m.liked ? '#FFD54F' : '#fff'} label={m.liked ? tr('Remove from favorites') : tr('Add to favorites')} onPress={m.like} />
          </View>

          {/* quick chips */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 }}>
            {p.stream ? <Chip icon="headphones" label={describeStream(p.stream)} /> : null}
            <Chip icon="speedometer" label={`${speed}×`} onPress={() => setSpeed(nextSpeed)} on={speed !== 1} />
            <Chip icon={p.sleepAt ? 'moon.fill' : 'moon'} label={p.sleepAt ? m.sleepLabel : tr('Sleep')} onPress={() => router.push('/sleep')} on={!!p.sleepAt} />
            {m.dl != null ? <Chip icon="arrow.down.circle" label={`${Math.round(m.dl * 100)}%`} /> : null}
            {p.segments.length ? <Chip icon="checkmark.circle.fill" label="SponsorBlock" /> : null}
          </View>

          {line ? (
            <Pressable onPress={() => router.push('/lyrics')} style={{ marginTop: 12 }} accessibilityRole="button" accessibilityLabel={tr('Lyrics: {text}. Open lyrics', { text: line.text })}>
              <Text style={[s.shadow, { color: '#fff', fontSize: 16, fontWeight: '700' }]} numberOfLines={1}>{line.text}</Text>
            </Pressable>
          ) : null}

          <View style={{ marginTop: 10 }}>
            <Scrubber position={p.position} duration={m.duration} segments={p.segments} onSeek={seek} />
          </View>
          {p.error ? <Text style={{ color: '#fff', backgroundColor: 'rgba(200,0,40,.55)', borderRadius: 8, padding: 6, textAlign: 'center', marginTop: 4 }}>{p.error}</Text> : null}

          {/* transport */}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}>
            <IconButton glass={false} name="shuffle" color={p.shuffle ? '#FFD54F' : 'rgba(255,255,255,.75)'} label={p.shuffle ? tr('Shuffle, on') : tr('Shuffle, off')} onPress={toggleShuffle} />
            <IconButton glass={false} name="backward.fill" size={34} color="#fff" label={tr('Previous')} onPress={previous} />
            <Pressable onPress={togglePlay} accessibilityRole="button" accessibilityLabel={p.playing ? tr('Pause') : tr('Play')} style={({ pressed }) => [{ width: 76, height: 76, borderRadius: 38, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', transform: [{ scale: pressed ? 0.94 : 1 }] }]}>
              <Icon name={p.buffering ? 'hourglass' : p.playing ? 'pause.fill' : 'play.fill'} size={36} color="#111" />
            </Pressable>
            <IconButton glass={false} name="forward.fill" size={34} color="#fff" label={tr('Next')} onPress={next} />
            <IconButton glass={false} name={p.repeat === 'one' ? 'repeat.1' : 'repeat'} color={p.repeat === 'off' ? 'rgba(255,255,255,.75)' : '#FFD54F'} label={tr('Repeat, {repeat}', { repeat: p.repeat })} onPress={m.cycleRepeat} />
          </View>

          <View style={{ marginTop: 6 }}><Volume /></View>

          {/* up next */}
          {upNext ? (
            <Pressable onPress={() => router.push('/queue')} style={({ pressed }) => [s.next, pressed && { opacity: 0.8 }]} accessibilityRole="button" accessibilityLabel={tr('Up next: {title}. Open queue', { title: upNext.title })}>
              <Art uri={upNext.thumb} size={38} radius={8} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ color: 'rgba(255,255,255,.7)', fontSize: 11, fontWeight: '800', letterSpacing: 0.8 }}>{tr('UP NEXT')}</Text>
                <Text style={{ color: '#fff', fontSize: 14, fontWeight: '600' }} numberOfLines={1}>{upNext.title} · {artistNames(upNext.artists)}</Text>
              </View>
              <Icon name="list.bullet" size={20} color="#fff" />
            </Pressable>
          ) : null}

          {/* tools */}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12 }} accessibilityLabel={tr('Player tools')}>
            <IconButton glass={false} name="quote.bubble" color="#fff" label={tr('Lyrics')} onPress={() => router.push('/lyrics')} />
            <View style={s.group}>
              {[
                { icon: 'headphones', label: tr('Sound and playback'), run: () => router.push('/settings/playback') },
                { icon: 'person.2', label: tr('Listen Together'), run: () => router.push('/together') },
                { icon: 'text.bubble', label: tr('Comments'), run: () => router.push({ pathname: '/comments', params: { id: cur.id } }) },
                { icon: 'square.and.arrow.up', label: tr('Share'), run: () => m.share(cur) },
              ].map((b, i) => (
                <Pressable key={b.label} onPress={b.run} accessibilityRole="button" accessibilityLabel={b.label} style={{ width: 52, height: 44, alignItems: 'center', justifyContent: 'center', borderLeftWidth: i ? StyleSheet.hairlineWidth : 0, borderLeftColor: 'rgba(255,255,255,.3)' }}>
                  <Icon name={b.icon} size={20} color="#fff" />
                </Pressable>
              ))}
            </View>
            <IconButton glass={false} name="list.bullet" color="#fff" label={tr('Up next')} onPress={() => router.push('/queue')} />
          </View>
          <Text style={{ color: 'rgba(255,255,255,.6)', fontSize: 12, textAlign: 'center', marginTop: 8 }} numberOfLines={1}>
            <Icon name="speaker.wave.2.fill" size={11} color="rgba(255,255,255,.6)" /> {device}
          </Text>
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  shadow: { textShadowColor: 'rgba(0,0,0,.4)', textShadowRadius: 6, textShadowOffset: { width: 0, height: 1 } },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 28, paddingHorizontal: 10, borderRadius: 14, backgroundColor: 'rgba(255,255,255,.16)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,.25)' },
  next: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12, padding: 8, paddingRight: 12, borderRadius: 14, backgroundColor: 'rgba(0,0,0,.22)' },
  group: { flexDirection: 'row', borderRadius: 22, height: 44, alignItems: 'center', backgroundColor: 'rgba(255,255,255,.16)', overflow: 'hidden' },
});
