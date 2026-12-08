import * as Device from 'expo-device';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, PanResponder, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { openActions } from '@/components/media';
import { useDock } from '@/components/player-drag';
import type { PlayerModel } from '@/components/player-model';
import { hiRes, SPEEDS, Volume } from '@/components/player-poster';
import { Scrubber } from '@/components/scrubber';
import { Text } from '@/components/text';
import { Icon } from '@/components/ui';
import { next, previous, seek, setSpeed, toggleShuffle, togglePlay } from '@/lib/player';
import { useSettings } from '@/lib/settings';
import { artistNames } from '@/lib/types';
import { describeStream } from '@/lib/yt/client';


import { tr } from '@/lib/i18n';
/**
 * Living background: three heavily blurred copies of the artwork drift, turn and breathe at
 * different speeds, so the song's own colours move behind the player. Native-driver only, so it
 * costs no JS work; it holds still with Reduce Motion or with background blur off.
 */
function Aurora({ uri, width, height, still }: { uri: string; width: number; height: number; still: boolean }) {
  const [t] = useState(() => new Animated.Value(0));
  const [u] = useState(() => new Animated.Value(0));
  useEffect(() => {
    let loops: Animated.CompositeAnimation[] = [];
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled || reduce || still) return;
      const yoyo = (v: Animated.Value, ms: number) =>
        Animated.loop(
          Animated.sequence([
            Animated.timing(v, { toValue: 1, duration: ms, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
            Animated.timing(v, { toValue: 0, duration: ms, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
          ]),
        );
      loops = [yoyo(t, 14000), yoyo(u, 19000)];
      loops.forEach((l) => l.start());
    });
    return () => {
      cancelled = true;
      loops.forEach((l) => l.stop());
    };
  }, [t, u, still]);

  const size = Math.max(width, height) * 1.1;
  const layer = { position: 'absolute' as const, width: size, height: size, left: (width - size) / 2, top: (height - size) / 2 };
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <View style={[StyleSheet.absoluteFill, { backgroundColor: '#05050a' }]} />
      <Animated.View
        style={[layer, { opacity: 0.95, transform: [
          { translateX: t.interpolate({ inputRange: [0, 1], outputRange: [-width * 0.22, width * 0.18] }) },
          { translateY: u.interpolate({ inputRange: [0, 1], outputRange: [-height * 0.12, height * 0.06] }) },
          { rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '50deg'] }) },
          { scale: u.interpolate({ inputRange: [0, 1], outputRange: [1.25, 1.55] }) },
        ] }]}>
        <Image source={{ uri }} blurRadius={70} style={{ width: '100%', height: '100%' }} contentFit="cover" cachePolicy="memory-disk" />
      </Animated.View>
      <Animated.View
        style={[layer, { opacity: 0.7, transform: [
          { translateX: u.interpolate({ inputRange: [0, 1], outputRange: [width * 0.25, -width * 0.15] }) },
          { translateY: t.interpolate({ inputRange: [0, 1], outputRange: [height * 0.2, height * 0.05] }) },
          { rotate: u.interpolate({ inputRange: [0, 1], outputRange: ['180deg', '120deg'] }) },
          { scaleX: -1.4 },
          { scaleY: 1.4 },
        ] }]}>
        <Image source={{ uri }} blurRadius={80} style={{ width: '100%', height: '100%' }} contentFit="cover" cachePolicy="memory-disk" />
      </Animated.View>
      <Animated.View
        style={[layer, { opacity: 0.55, transform: [
          { translateY: u.interpolate({ inputRange: [0, 1], outputRange: [height * 0.35, height * 0.22] }) },
          { rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['-90deg', '-40deg'] }) },
          { scale: t.interpolate({ inputRange: [0, 1], outputRange: [1.6, 1.3] }) },
        ] }]}>
        <Image source={{ uri }} blurRadius={90} style={{ width: '100%', height: '100%' }} contentFit="cover" cachePolicy="memory-disk" />
      </Animated.View>
      {/* Keeps white text readable on any artwork: light at the top, darker under the controls. */}
      <LinearGradient colors={['rgba(0,0,0,.28)', 'rgba(0,0,0,.18)', 'rgba(0,0,0,.45)', 'rgba(0,0,0,.72)']} locations={[0, 0.35, 0.65, 1]} style={StyleSheet.absoluteFill} />
    </View>
  );
}

/** Small frosted circle, as on Apple Music's title row. */
function Round({ icon, label, onPress, color = '#fff' }: { icon: string; label: string; onPress: () => void; color?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={8} style={({ pressed }) => [s.round, pressed && { opacity: 0.7, transform: [{ scale: 0.92 }] }]}>
      <Icon name={icon} size={17} color={color} />
    </Pressable>
  );
}

/** Bare glyph with a soft press bloom; `on` adds a dot underneath (shuffle, repeat). */
function Glyph({ icon, label, onPress, size = 22, color = '#fff', on }: { icon: string; label: string; onPress: () => void; size?: number; color?: string; on?: boolean }) {
  const box = size + 24;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityState={on == null ? undefined : { selected: on }} hitSlop={6} style={({ pressed }) => [{ width: box, height: box, borderRadius: box / 2, alignItems: 'center', justifyContent: 'center' }, pressed && { backgroundColor: 'rgba(255,255,255,.12)', transform: [{ scale: 0.9 }] }]}>
      <Icon name={icon} size={size} color={color} />
      {on ? <View style={s.dot} /> : null}
    </Pressable>
  );
}

const DIM = 'rgba(255,255,255,.62)';

/** "Aurora": the default Now Playing. Living colour background, floating cover, calm controls. */
export function AuroraPlayer({ m }: { m: PlayerModel }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const speed = useSettings((x) => x.playbackSpeed);
  const blur = useSettings((x) => x.blurBackground);
  const cur = m.cur!;
  const p = m.p;
  const device = Device.modelName ?? tr('This phone');
  const nextSpeed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] ?? 1;

  // The cover takes whatever height is left between header and controls, up to full width.
  const [room, setRoom] = useState(width);
  const art = Math.max(150, Math.min(width - 52, room - 8)); // edge to edge with the text, like Spotify

  // Cover breathes: full size while playing, settles back when paused.
  const [scale] = useState(() => new Animated.Value(1));
  useEffect(() => {
    Animated.spring(scale, { toValue: p.playing || p.buffering ? 1 : 0.95, useNativeDriver: true, speed: 9, bounciness: 7 }).start();
  }, [p.playing, p.buffering, scale]);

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
  const tilt = dragX.interpolate({ inputRange: [-width, 0, width], outputRange: ['-8deg', '0deg', '8deg'] });

  // Everything that isn't core playback lives in the ⋯ sheet, so the screen stays calm.
  const more = () =>
    openActions(cur, [
      { icon: 'speedometer', label: tr('Playback speed: {speed}× (tap for {nextSpeed}×)', { speed: speed, nextSpeed: nextSpeed }), run: () => setSpeed(nextSpeed) },
      { icon: 'text.bubble', label: tr('Comments'), run: () => router.push({ pathname: '/comments', params: { id: cur.id } }) },
      { icon: 'person.2', label: tr('Listen Together'), run: () => router.push('/together') },
      { icon: 'headphones', label: tr('Sound and playback · {device}', { device: device }), run: () => router.push('/settings/playback') },
    ]);

  const quality = [p.stream ? describeStream(p.stream) : '', speed !== 1 ? `${speed}×` : '', p.sleepAt ? `Sleep ${m.sleepLabel}` : '', m.dl != null ? `Saving ${Math.round(m.dl * 100)}%` : '']
    .filter(Boolean)
    .join('  ·  ');

  return (
    <View style={{ flex: 1 }}>
      <Aurora uri={cur.thumb} width={width} height={height} still={!blur} />

      <View style={{ flex: 1, paddingTop: insets.top + 6, paddingBottom: insets.bottom + 10, paddingHorizontal: 26 }}>
        {/* header: grabber, close, where it's playing from */}
        <View style={{ alignItems: 'center' }}>
          <View style={s.grab} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4, marginHorizontal: -12 }}>
          <Glyph icon="chevron.down" size={22} label={tr('Close player')} onPress={dismiss} />
          <Text style={{ flex: 1, textAlign: 'center', color: DIM, fontSize: 12, fontWeight: '700', letterSpacing: 0.4 }} numberOfLines={1}>{p.queueTitle || tr('Your queue')}</Text>
          <View style={{ width: 46 }} />
        </View>

        {/* cover */}
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} onLayout={(e) => setRoom(e.nativeEvent.layout.height)}>
          <Animated.View {...swipe.panHandlers} style={{ width: art, height: art, transform: [{ translateX: dragX }, { rotate: tilt }, { scale }] }}>
            <View style={[s.cover, { width: art, height: art }]}>
              <Image source={{ uri: hiRes(cur.thumb) }} placeholder={{ uri: cur.thumb }} recyclingKey={cur.id} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={300} accessibilityLabel={tr('Artwork, swipe for next or previous song')} />
            </View>
          </Animated.View>
        </View>

        {/* title */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: '#fff', fontSize: 21, fontWeight: '800', letterSpacing: -0.3 }} numberOfLines={1}>{cur.title}</Text>
            <Pressable onPress={() => m.openArtist(cur)} accessibilityRole="link" accessibilityLabel={tr('Artist: {artistNames}', { artistNames: artistNames(cur.artists) })}>
              <Text style={{ color: DIM, fontSize: 18, marginTop: 1 }} numberOfLines={1}>{artistNames(cur.artists)}</Text>
            </Pressable>
          </View>
          <Round icon={m.liked ? 'star.fill' : 'star'} color={m.liked ? '#FFD54F' : '#fff'} label={m.liked ? tr('Remove from favorites') : tr('Add to favorites')} onPress={m.like} />
          <Round icon="ellipsis" label={tr('More: add to playlist, speed, sleep timer, comments, share')} onPress={more} />
        </View>

        {/* seek */}
        <View style={{ marginTop: 18 }}>
          <Scrubber position={p.position} duration={m.duration} segments={p.segments} onSeek={seek} center={quality || undefined} />
        </View>
        {p.error ? <Text style={s.error}>{p.error}</Text> : null}

        {/* transport */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 34, marginTop: 6 }}>
          <Glyph icon="backward.fill" size={38} label={tr('Previous')} onPress={previous} />
          <Glyph icon={p.buffering ? 'hourglass' : p.playing ? 'pause.fill' : 'play.fill'} size={54} label={p.playing ? tr('Pause') : tr('Play')} onPress={togglePlay} />
          <Glyph icon="forward.fill" size={38} label={tr('Next')} onPress={next} />
        </View>

        <View style={{ marginTop: 8 }}><Volume /></View>

        {/* tools */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12, marginHorizontal: -10 }}>
          <Glyph icon="quote.bubble" color={DIM} label={tr('Lyrics')} onPress={() => router.push('/lyrics')} />
          <Glyph icon="shuffle" color={p.shuffle ? '#fff' : DIM} on={p.shuffle} label={p.shuffle ? tr('Shuffle, on') : tr('Shuffle, off')} onPress={toggleShuffle} />
          <Glyph icon="speaker.wave.2.fill" color={DIM} label={tr('Playing on {device}. Sound and playback', { device: device })} onPress={() => router.push('/settings/playback')} />
          <Glyph icon={p.repeat === 'one' ? 'repeat.1' : 'repeat'} color={p.repeat === 'off' ? DIM : '#fff'} on={p.repeat !== 'off'} label={tr('Repeat, {repeat}', { repeat: p.repeat })} onPress={m.cycleRepeat} />
          <Glyph icon="list.bullet" color={DIM} label={m.upNext ? tr('Up next: {title}. Open queue', { title: m.upNext.title }) : tr('Open queue')} onPress={() => router.push('/queue')} />
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  round: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,.16)' },
  grab: { width: 38, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,.45)' },
  cover: { borderRadius: 10, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,.08)', boxShadow: '0 22px 44px rgba(0,0,0,.45)' },
  dot: { position: 'absolute', bottom: 4, width: 4, height: 4, borderRadius: 2, backgroundColor: '#fff' },
  error: { color: '#fff', backgroundColor: 'rgba(200,0,40,.55)', borderRadius: 8, padding: 6, textAlign: 'center', marginTop: 4 },
});
