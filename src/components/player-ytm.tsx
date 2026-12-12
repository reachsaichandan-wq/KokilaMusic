import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEvent, useEventListener } from 'expo';
import { VideoAirPlayButton, VideoView, useVideoPlayer, type VideoPlayer } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, FlatList, PanResponder, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { openActions, openPlaylistPicker, ShelfView } from '@/components/media';
import { useDock } from '@/components/player-drag';
import { compact, type PlayerModel } from '@/components/player-model';
import { useTrack } from '@/components/scrubber';
import { Text } from '@/components/text';
import { Icon } from '@/components/ui';
import { useLoad } from '@/lib/hooks';
import { useTogether } from '@/lib/together';
import { useTiltFullscreen } from '@/lib/tilt-fullscreen';
import {
  addToQueue,
  moveInQueue,
  playQueue,
  next,
  pause,
  previous,
  reclaimNowPlaying,
  replaceUpcoming,
  seek,
  skipTo,
  toggleShuffle,
  togglePlay,
  upcoming,
  usePlayer,
  yieldToVideo,
} from '@/lib/player';
import { artistNames, fmtTime, itemToTrack, type Shelf, type Track } from '@/lib/types';
import { chipQueue, queueMixes, rateVideo, related, videoFor, videoInfo, type QueueChip } from '@/lib/yt/client';

import { NativeCastButton, openCastPicker } from '@/lib/cast';
import { tr } from '@/lib/i18n';
// The YouTube Music layout: Song/Video switch, square cover, action chips, slim seek bar, a big
// round play button, and the queue pulled up from the bottom over a full-bleed cover.

const WHITE = '#fff';
const DIM = 'rgba(255,255,255,.62)';
const CHIP = 'rgba(255,255,255,.1)';
const ROW = 72;

const hiRes = (u?: string) =>
  !u ? u : /=w\d+-h\d+/.test(u) ? u.replace(/=w\d+-h\d+[^&?]*/, '=w1080-h1080-l90-rj') : u.replace(/\/(hq|mq|sd)default\.jpg/, '/hq720.jpg');

// expo-video players are mutated through helpers (the compiler forbids writing hook values).
const setTime = (pl: VideoPlayer, s: number) => { pl.currentTime = s; };
const setNotify = (pl: VideoPlayer, on: boolean) => { pl.showNowPlayingNotification = on; };
const setStaysActive = (pl: VideoPlayer) => { pl.staysActiveInBackground = true; };

export function YtmPlayer({ m }: { m: PlayerModel }) {
  const dock = useDock();
  const room = useTogether((s) => s.status);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const cur = m.cur!;
  const p = m.p;

  // ── geometry: collapsed (queue closed) and expanded (queue open) positions ──
  const HANDLE = 64 + Math.max(insets.bottom, 12);
  const headerTop = insets.top + 4;
  const artTop = headerTop + 60;
  const sheetClosed = height - HANDLE;
  const TITLE = 72;
  const CHIPS = 64;
  const SEEK = 46;
  const TRANSPORT = 104;
  const art = Math.max(160, Math.min(width - 32, sheetClosed - 12 - TRANSPORT - SEEK - CHIPS - TITLE - 20 - artTop));
  const titleTop = artTop + art + 20;
  const seekTop = titleTop + TITLE + CHIPS;
  const transportTop = seekTop + SEEK;
  const sheetOpen = Math.round(height * 0.58);
  const transportOpen = sheetOpen - TRANSPORT - 4;
  const seekOpen = transportOpen - SEEK;
  const titleOpen = seekOpen - TITLE;

  // Tapping the title opens Related (YouTube Music's "You might also like" sheet).
  const [showRelated, setShowRelated] = useState(false);
  // ── queue sheet ──
  const [sheet] = useState(() => new Animated.Value(0));
  const [open, setOpen] = useState(false);
  const [ctl] = useState(() => {
    let at = 0;
    let range = 1;
    const go = (to: 0 | 1, vy = 0) => {
      at = to;
      setOpen(to === 1);
      Animated.spring(sheet, { toValue: to, velocity: -vy, useNativeDriver: true, bounciness: 2, speed: 14 }).start();
    };
    const pan = PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => sheet.setValue(Math.min(1, Math.max(0, at - g.dy / range))),
      onPanResponderRelease: (_, g) => {
        const v = Math.min(1, Math.max(0, at - g.dy / range));
        go(g.vy < -0.5 ? 1 : g.vy > 0.5 ? 0 : v > 0.5 ? 1 : 0, g.vy);
      },
      onPanResponderTerminate: () => go(at as 0 | 1),
    });
    return { pan, go, setRange: (r: number) => { range = Math.max(1, r); } };
  });
  ctl.setRange(sheetClosed - sheetOpen);
  // While the queue is up, a downward drag closes it instead of docking the player.
  useEffect(() => {
    dock.onScroll({ nativeEvent: { contentOffset: { y: open || showRelated ? 100 : 0 } } });
  }, [open, showRelated, dock]);

  const lerp = (a: number, b: number) => sheet.interpolate({ inputRange: [0, 1], outputRange: [0, b - a], extrapolate: 'clamp' });
  const fadeOut = sheet.interpolate({ inputRange: [0, 0.45], outputRange: [1, 0], extrapolate: 'clamp' });
  const fadeIn = sheet.interpolate({ inputRange: [0.2, 1], outputRange: [0, 1], extrapolate: 'clamp' });

  // ── Song / Video ──
  const [mode, setMode] = useState<'song' | 'video'>('song');
  const video = useSongVideo(m, mode, () => setMode('song'));
  const isVideo = mode === 'video';
  const playing = isVideo ? video.playing : p.playing;
  const position = isVideo ? video.time : p.position;
  const duration = isVideo ? video.duration || m.duration : m.duration;

  const [dislike, setDislike] = useState<string | null>(null);
  const disliked = dislike === cur.id;
  const rate = () => {
    const v = !disliked;
    setDislike(v ? cur.id : null);
    rateVideo(cur.id, v ? 'dislike' : 'none').catch(() => {});
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#1d0f0f' }}>
      {/* Background: the cover, blurred and darkened (YouTube Music tints by the cover). */}
      <Image source={{ uri: cur.thumb }} blurRadius={80} style={StyleSheet.absoluteFill} contentFit="cover" />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(28,12,12,.72)' }]} />

      {/* Queue open: the cover fills the top edge to edge. */}
      <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: sheetOpen + 24, opacity: fadeIn }}>
        <Image source={{ uri: hiRes(cur.thumb) }} placeholder={{ uri: cur.thumb }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
        <LinearGradient colors={['rgba(0,0,0,.45)', 'rgba(0,0,0,0)', 'rgba(20,8,8,.55)', 'rgba(20,8,8,.96)']} locations={[0, 0.25, 0.62, 1]} style={StyleSheet.absoluteFill} />
      </Animated.View>

      {/* Header */}
      <View style={{ position: 'absolute', top: headerTop, left: 8, right: 8, height: 52, flexDirection: 'row', alignItems: 'center' }}>
        <Tap icon="chevron.down" label={tr('Close player')} onPress={dock.dismiss} />
        <Tap icon={room === 'in_room' ? 'person.2.fill' : 'person.2'} label={room === 'in_room' ? tr('Listen Together, in a room') : tr('Listen Together')} dot={room === 'in_room'} onPress={() => router.push('/together')} />
        <View style={{ flex: 1 }} />
        {Platform.OS === 'ios' ? (
          <View style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel={tr('AirPlay')}>
            <VideoAirPlayButton tint={WHITE} activeTint="#ff4e6a" prioritizeVideoDevices={isVideo} style={{ width: 30, height: 30 }} />
          </View>
        ) : (
          <CastTap />
        )}
        <Tap icon="ellipsis" label={tr('More actions')} onPress={() => openActions(cur)} />
      </View>

      {/* Song / Video switch: centred on the screen, whatever sits either side. */}
      <View pointerEvents="box-none" style={{ position: 'absolute', top: headerTop, left: 0, right: 0, height: 52, alignItems: 'center', justifyContent: 'center' }}>
        <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: 'rgba(0,0,0,.35)', borderRadius: 22, padding: 3 }}>
          <Seg icon="headphones" label={tr('Song')} on={!isVideo} onPress={() => setMode('song')} />
          <Seg icon="play.rectangle" label={tr('Video')} on={isVideo} onPress={() => setMode('video')} />
        </View>
      </View>

      {/* Cover, or the music video */}
      <Animated.View style={{ position: 'absolute', top: artTop, left: (width - art) / 2, width: art, height: art, opacity: fadeOut, alignItems: 'center', justifyContent: 'center' }}>
        {isVideo ? (
          <VideoFrame video={video} cur={cur} width={width - 24} max={art} />
        ) : (
          <Image
            source={{ uri: hiRes(cur.thumb) }}
            placeholder={{ uri: cur.thumb }}
            style={{ width: art, height: art, borderRadius: 14 }}
            contentFit="cover"
            transition={250}
            accessibilityLabel={tr('Cover of {title}', { title: cur.title })}
          />
        )}
      </Animated.View>

      {/* Title and artist */}
      <Animated.View style={{ position: 'absolute', top: titleTop, left: 24, right: 24, height: TITLE, transform: [{ translateY: lerp(titleTop, titleOpen) }] }}>
        <Pressable onPress={() => setShowRelated(true)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }} accessibilityRole="button" accessibilityLabel={tr('{title}, show related music', { title: cur.title })}>
          <Text style={{ color: WHITE, fontSize: 28, fontWeight: '800', letterSpacing: -0.3, flexShrink: 1 }} numberOfLines={1}>{cur.title}</Text>
          <Icon name="chevron.right" size={18} color={DIM} />
        </Pressable>
        <Pressable onPress={() => m.openArtist(cur)} accessibilityRole="link">
          <Text style={{ color: DIM, fontSize: 18, marginTop: 4 }} numberOfLines={1}>{artistNames(cur.artists)}</Text>
        </Pressable>
      </Animated.View>

      {/* Action chips */}
      <Animated.View pointerEvents={open ? 'none' : 'auto'} style={{ position: 'absolute', top: titleTop + TITLE, left: 0, right: 0, height: CHIPS, opacity: fadeOut }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 24, alignItems: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: CHIP, borderRadius: 22, height: 44 }}>
            <Pressable onPress={m.like} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 16, paddingRight: 12, height: 44 }} accessibilityRole="button" accessibilityLabel={m.liked ? tr('Liked') : tr('Like')} accessibilityState={{ selected: m.liked }}>
              <Icon name={m.liked ? 'hand.thumbsup.fill' : 'hand.thumbsup'} size={20} color={WHITE} />
              {m.rating?.likes ? <Text style={{ color: WHITE, fontSize: 15, fontWeight: '600' }}>{compact(m.rating.likes).replace('.0', '').toLowerCase()}</Text> : null}
            </Pressable>
            <View style={{ width: 1, height: 22, backgroundColor: 'rgba(255,255,255,.25)' }} />
            <Pressable onPress={rate} style={{ paddingLeft: 12, paddingRight: 16, height: 44, justifyContent: 'center' }} accessibilityRole="button" accessibilityLabel={tr('Dislike')} accessibilityState={{ selected: disliked }}>
              <Icon name={disliked ? 'hand.thumbsdown.fill' : 'hand.thumbsdown'} size={20} color={WHITE} />
            </Pressable>
          </View>
          <Chip icon="quote.opening" label={tr('Lyrics')} onPress={() => router.push('/lyrics')} />
          <Chip icon="text.badge.plus" label={tr('Save')} onPress={() => openPlaylistPicker([cur])} />
          <Chip icon="square.and.arrow.up" label={tr('Share')} onPress={() => m.share(cur)} />
          <Chip icon={m.dl != null ? 'arrow.down.circle.dotted' : m.downloaded ? 'checkmark.circle.fill' : 'arrow.down.circle'} label={m.dl != null ? `${Math.round(m.dl * 100)}%` : m.downloaded ? tr('Downloaded') : tr('Download')} onPress={m.save} />
          <Chip icon="text.bubble" label={tr('Comments')} onPress={() => router.push({ pathname: '/comments', params: { id: cur.id } })} />
          <Chip icon={p.sleepAt ? 'moon.fill' : 'moon'} label={p.sleepAt ? m.sleepLabel : tr('Sleep timer')} onPress={() => router.push('/sleep')} />
        </ScrollView>
      </Animated.View>

      {/* Seek bar */}
      <Animated.View style={{ position: 'absolute', top: seekTop, left: 24, right: 24, height: SEEK, transform: [{ translateY: lerp(seekTop, seekOpen) }] }}>
        <Seek position={position} duration={duration} onSeek={isVideo ? video.seek : seek} />
      </Animated.View>

      {/* Transport */}
      <Animated.View style={{ position: 'absolute', top: transportTop, left: 16, right: 16, height: TRANSPORT, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', transform: [{ translateY: lerp(transportTop, transportOpen) }] }}>
        <Tap icon="shuffle" size={26} color={p.shuffle ? WHITE : DIM} label={p.shuffle ? tr('Shuffle, on') : tr('Shuffle, off')} onPress={toggleShuffle} dot={p.shuffle} />
        <Tap icon="backward.end.fill" size={36} label={tr('Previous')} onPress={previous} />
        <Pressable onPress={isVideo ? video.toggle : togglePlay} accessibilityRole="button" accessibilityLabel={playing ? tr('Pause') : tr('Play')} style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.94 : 1 }] })}>
          <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: WHITE, alignItems: 'center', justifyContent: 'center' }}>
            {(isVideo ? video.state === 'loading' : p.buffering) ? <ActivityIndicator color="#000" /> : <Icon name={playing ? 'pause.fill' : 'play.fill'} size={40} color="#000" />}
          </View>
        </Pressable>
        <Tap icon="forward.end.fill" size={36} label={tr('Next')} onPress={next} />
        <Tap icon={p.repeat === 'one' ? 'repeat.1' : 'repeat'} size={26} color={p.repeat === 'off' ? DIM : WHITE} label={tr('Repeat, {repeat}', { repeat: p.repeat })} onPress={m.cycleRepeat} dot={p.repeat !== 'off'} />
      </Animated.View>

      {/* Queue */}
      <Animated.View
        style={{
          position: 'absolute',
          top: sheetOpen,
          left: 0,
          right: 0,
          height: height - sheetOpen,
          borderTopLeftRadius: 18,
          borderTopRightRadius: 18,
          transform: [{ translateY: sheet.interpolate({ inputRange: [0, 1], outputRange: [sheetClosed - sheetOpen, 0], extrapolate: 'clamp' }) }],
        }}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#1a1414', borderTopLeftRadius: 18, borderTopRightRadius: 18, opacity: fadeIn }]} />
        <View {...ctl.pan.panHandlers}>
          <Pressable onPress={() => ctl.go(open ? 0 : 1)} accessibilityRole="button" accessibilityLabel={open ? tr('Close queue') : tr('Open your queue')} style={{ alignItems: 'center', paddingTop: 10, height: open ? 28 : HANDLE }}>
            <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,.35)' }} />
            <Animated.Text style={{ color: DIM, fontSize: 16, fontWeight: '600', marginTop: 14, opacity: fadeOut }}>{tr('Your queue')}</Animated.Text>
          </Pressable>
        </View>
        <QueuePanel cur={cur} active={open} pan={ctl.pan.panHandlers} bottom={insets.bottom} />
      </Animated.View>

      {showRelated ? <RelatedSheet cur={cur} playing={playing} onToggle={isVideo ? video.toggle : togglePlay} onClose={() => setShowRelated(false)} /> : null}
    </View>
  );
}

/* ---------- pieces ---------- */

/**
 * Android's cast button: picks a Chromecast (or controls the one playing). The native Cast button
 * has to be on screen for the Cast dialog to open, so an invisible one sits under ours.
 */
function CastTap() {
  const device = usePlayer((s) => s.castDevice);
  return (
    <View>
      {NativeCastButton ? <NativeCastButton style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} importantForAccessibility="no-hide-descendants" /> : null}
      <Tap
        icon={device ? 'cast.connected' : 'airplayaudio'}
        color={device ? ACCENT_CAST : WHITE}
        label={device ? tr('Casting to {device}', { device }) : tr('Cast')}
        onPress={() => void openCastPicker()}
      />
    </View>
  );
}

const ACCENT_CAST = '#ff4e6a';

function Tap({ icon, label, onPress, size = 24, color = WHITE, dot }: { icon: string; label: string; onPress: () => void; size?: number; color?: string; dot?: boolean }) {
  return (
    <Pressable onPress={onPress} hitSlop={6} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => ({ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
      <Icon name={icon} size={size} color={color} />
      {dot ? <View style={{ position: 'absolute', bottom: 4, width: 4, height: 4, borderRadius: 2, backgroundColor: WHITE }} /> : null}
    </Pressable>
  );
}

function Seg({ icon, label, on, onPress }: { icon: string; label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: on }} style={{ width: 64, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? 'rgba(255,255,255,.18)' : 'transparent' }}>
      <Icon name={icon} size={20} color={on ? WHITE : DIM} />
    </Pressable>
  );
}

function Chip({ icon, label, onPress }: { icon: string; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 18, borderRadius: 22, backgroundColor: CHIP, opacity: pressed ? 0.7 : 1 })}>
      <Icon name={icon} size={19} color={WHITE} />
      <Text style={{ color: WHITE, fontSize: 15, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

/** Thin white seek line; the knob shows while dragging. */
function Seek({ position, duration, onSeek }: { position: number; duration: number; onSeek: (s: number) => void }) {
  const t = useTrack();
  const [drag, setDrag] = useState<number | null>(null);
  const shown = drag ?? position;
  const pct = duration > 0 ? Math.min(1, Math.max(0, shown / duration)) : 0;
  const at = (x: number) => t.frac(x) * duration;
  return (
    <View>
      <View
        onLayout={(e) => t.measure(e.currentTarget)}
        style={{ height: 22, justifyContent: 'center' }}
        onStartShouldSetResponder={() => duration > 0}
        onMoveShouldSetResponder={() => duration > 0}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => { t.measure(e.currentTarget); setDrag(at(e.nativeEvent.pageX)); }}
        onResponderMove={(e) => setDrag(at(e.nativeEvent.pageX))}
        onResponderRelease={(e) => { onSeek(at(e.nativeEvent.pageX)); setDrag(null); }}
        onResponderTerminate={() => setDrag(null)}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={tr('Seek')}
        accessibilityValue={{ text: tr('{n} of {n2}', { n: fmtTime(shown), n2: fmtTime(duration) }) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => onSeek(Math.max(0, position + (e.nativeEvent.actionName === 'increment' ? 10 : -10)))}>
        <View style={{ height: drag != null ? 5 : 3, borderRadius: 3, backgroundColor: 'rgba(255,255,255,.22)' }}>
          <View style={{ height: '100%', width: `${pct * 100}%`, borderRadius: 3, backgroundColor: WHITE }} />
        </View>
        {drag != null ? <View pointerEvents="none" style={{ position: 'absolute', left: `${pct * 100}%`, marginLeft: -7, width: 14, height: 14, borderRadius: 7, backgroundColor: WHITE }} /> : null}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
        <Text style={{ color: DIM, fontSize: 13, fontVariant: ['tabular-nums'] }}>{fmtTime(shown)}</Text>
        <Text style={{ color: DIM, fontSize: 13, fontVariant: ['tabular-nums'] }}>{fmtTime(duration)}</Text>
      </View>
    </View>
  );
}

/* ---------- Song / Video switch ---------- */

/**
 * The music video in place of the cover. Tap shows its controls (play, full screen); full screen
 * uses the system player (native controls, rotation, PiP) and returns here playing.
 */
function VideoFrame({ video, cur, width, max }: { video: ReturnType<typeof useSongVideo>; cur: Track; width: number; max: number }) {
  const ref = useRef<VideoView>(null);
  const [chrome, setChrome] = useState(true);
  const [full, setFull] = useState(false);
  const size = video.player.videoTrack?.size;
  const portrait = !!size && size.height > size.width;
  // Landscape videos fill the width at 16:9; vertical ones (Shorts) fit the cover's square.
  const box = portrait ? { width: max, height: max } : { width, height: (width * 9) / 16 };
  useEffect(() => {
    if (!chrome || video.state !== 'ready') return;
    const t = setTimeout(() => setChrome(false), 3000);
    return () => clearTimeout(t);
  }, [chrome, video.state, video.playing]);
  const fullscreen = () => {
    setChrome(false);
    ref.current?.enterFullscreen().catch(() => {});
  };
  useTiltFullscreen(ref, video.state === 'ready' && video.ready && !portrait);
  return (
    <View style={{ ...box, borderRadius: 10, overflow: 'hidden', backgroundColor: '#000' }}>
      {video.ready ? (
        <VideoView
          ref={ref}
          player={video.player}
          style={{ flex: 1 }}
          contentFit="contain"
          nativeControls={full}
          allowsPictureInPicture
          startsPictureInPictureAutomatically
          fullscreenOptions={{ enable: true, orientation: portrait ? 'portrait' : 'landscape', autoExitOnRotate: !portrait }}
          onFullscreenEnter={() => setFull(true)}
          onFullscreenExit={() => {
            setFull(false);
            video.player.play();
          }}
        />
      ) : null}
      {video.state !== 'ready' ? (
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <Image source={{ uri: hiRes(cur.thumb) }} style={[StyleSheet.absoluteFill, { opacity: 0.35 }]} contentFit="cover" />
          {video.state === 'none' ? <Text style={{ color: WHITE, fontWeight: '600' }}>{tr('No video for this song')}</Text> : <ActivityIndicator color={WHITE} />}
        </View>
      ) : (
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setChrome((c) => !c)} accessibilityRole="button" accessibilityLabel={chrome ? tr('Hide video controls') : tr('Show video controls')}>
          {chrome ? (
            <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,.35)', alignItems: 'center', justifyContent: 'center' }]}>
              <Pressable onPress={video.toggle} hitSlop={10} accessibilityRole="button" accessibilityLabel={video.playing ? tr('Pause video') : tr('Play video')}>
                <Icon name={video.playing ? 'pause.fill' : 'play.fill'} size={40} color={WHITE} />
              </Pressable>
              <Pressable onPress={fullscreen} hitSlop={10} accessibilityRole="button" accessibilityLabel={tr('Full screen')} style={{ position: 'absolute', right: 10, bottom: 10, width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="arrow.up.left.and.arrow.down.right" size={20} color={WHITE} />
              </Pressable>
            </View>
          ) : null}
        </Pressable>
      )}
    </View>
  );
}

type VideoState = 'idle' | 'loading' | 'ready' | 'none';

/** The video gives the song back: music resumes where the video was (when it is the same cut). */
function handOff(player: VideoPlayer, songDuration: number) {
  try {
    handBack(player, songDuration);
  } catch {
    // The player was already released (the screen closed): just give the lock screen back.
    reclaimNowPlaying();
  }
}
function handBack(player: VideoPlayer, songDuration: number) {
  const at = player.currentTime;
  const wasPlaying = player.playing;
  const sync = !!player.duration && Math.abs(player.duration - songDuration) < 4;
  player.pause();
  setNotify(player, false);
  reclaimNowPlaying();
  if (sync && at > 1) seek(at);
  if (wasPlaying && !usePlayer.getState().playing) togglePlay();
}

/**
 * Video mode: the song's music video plays in place of the cover. Music pauses and hands over at
 * the same point; switching back (or closing the player) hands the position back to the music.
 */
function useSongVideo(m: PlayerModel, mode: 'song' | 'video', giveUp: () => void) {
  const cur = m.cur!;
  const on = mode === 'video';
  const player = useVideoPlayer(null, (pl) => {
    // Nothing else here: on iOS, setting staysActiveInBackground or showNowPlayingNotification makes
    // expo-video re-evaluate the shared audio session, and with no video playing it switches to
    // "mix with others", which hides the music's lock-screen player and Dynamic Island. Video mode
    // sets them when it starts.
    pl.timeUpdateEventInterval = 0.5;
  });
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  const { currentTime } = useEvent(player, 'timeUpdate', { currentTime: 0, currentLiveTimestamp: null, currentOffsetFromLive: null, bufferedPosition: 0 });
  const { data: vid, loading: finding } = useLoad(() => (on ? videoFor(cur) : Promise.resolve(null)), [on, cur.id]);
  const { data: info, loading: resolving } = useLoad(() => (on && vid ? videoInfo(vid) : Promise.resolve(null)), [on, vid]);
  const missing = on && !finding && !vid;

  // Same cut (lengths match): carry the position across. An official video with an intro starts at 0.
  const sameCut = (d?: number) => !!d && Math.abs(d - m.duration) < 4;
  const handed = useRef<string | null>(null);
  // Only a video that really played to its end moves the queue on. On Android the empty player
  // (no source yet, song mode) reports "ended" as soon as the screen opens, which skipped the song.
  const onRef = useRef(on);
  useEffect(() => {
    onRef.current = on;
  }, [on]);
  useEventListener(player, 'playToEnd', () => {
    if (onRef.current && handed.current && player.duration > 0) next();
  });

  useEffect(() => {
    if (!on || !info) return;
    yieldToVideo();
    setStaysActive(player);
    setNotify(player, true);
    const at = usePlayer.getState().position;
    const sync = sameCut(info.duration);
    handed.current = info.id;
    player
      .replaceAsync({ uri: info.hls ?? info.file ?? '', contentType: info.hls ? 'hls' : 'progressive', metadata: { title: cur.title, artist: artistNames(cur.artists), artwork: cur.thumb } })
      .then(() => {
        if (sync && at > 1) setTime(player, at);
        player.play();
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, info, player]);

  // A new song while in video mode: keep the music quiet until its video takes over.
  useEffect(() => {
    if (on) pause();
  }, [on, cur.id]);

  useEffect(() => {
    if (!missing) return;
    void Promise.resolve().then(() => {
      Alert.alert(tr('No video'), tr('This song has no music video.'));
      giveUp();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing]);

  // Back to the song (or the player closes): the music resumes where the video was.
  useEffect(() => {
    if (on) return;
    if (!handed.current) return;
    handed.current = null;
    handOff(player, m.duration);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on]);
  useEffect(() => () => {
    if (handed.current) handOff(player, m.duration);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const state: VideoState = !on ? 'idle' : missing ? 'none' : finding || resolving || !info || status === 'loading' || status === 'idle' ? 'loading' : 'ready';
  return {
    player,
    state,
    ready: !!info && on,
    playing: isPlaying,
    time: currentTime,
    duration: player.duration || info?.duration || 0,
    toggle: () => (player.playing ? player.pause() : player.play()),
    seek: (s: number) => setTime(player, Math.max(0, s)),
  };
}

/* ---------- Related (tap the title) ---------- */

function RelatedSheet({ cur, playing, onToggle, onClose }: { cur: Track; playing: boolean; onToggle: () => void; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { data: shelves, error, loading, reload } = useLoad(() => related(cur.id), [cur.id]);
  const [y] = useState(() => new Animated.Value(height));
  const [ctl] = useState(() => {
    let done = () => {};
    const close = () => Animated.timing(y, { toValue: height, duration: 220, useNativeDriver: true }).start(() => done());
    const pan = PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dy > 6 && g.dy > Math.abs(g.dx),
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => y.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => (g.dy > 120 || g.vy > 0.8 ? close() : Animated.spring(y, { toValue: 0, useNativeDriver: true, bounciness: 2 }).start()),
      onPanResponderTerminate: () => Animated.spring(y, { toValue: 0, useNativeDriver: true }).start(),
    });
    return { pan, close, onDone: (f: () => void) => { done = f; } };
  });
  ctl.onDone(onClose);
  useEffect(() => {
    Animated.spring(y, { toValue: 0, useNativeDriver: true, bounciness: 2, speed: 14 }).start();
  }, [y]);
  const top = insets.top + 76;
  const shown = (shelves ?? []).filter((x) => x.items.length);

  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#140b0b', opacity: y.interpolate({ inputRange: [0, height], outputRange: [1, 0], extrapolate: 'clamp' }) }]}>
        {/* The playing song, compact: tap it to go back to the player. */}
        <Pressable onPress={ctl.close} accessibilityRole="button" accessibilityLabel={tr('Back to {title}', { title: cur.title })} style={{ position: 'absolute', top: insets.top + 8, left: 16, right: 8, height: 60, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Image source={{ uri: cur.thumb }} style={{ width: 52, height: 52, borderRadius: 4 }} contentFit="cover" />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: WHITE, fontSize: 17, fontWeight: '600' }} numberOfLines={1}>{cur.title}</Text>
            <Text style={{ color: DIM, fontSize: 15 }} numberOfLines={1}>{artistNames(cur.artists)}</Text>
          </View>
          {Platform.OS === 'ios' ? (
            <View style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <VideoAirPlayButton tint={WHITE} activeTint="#ff4e6a" style={{ width: 28, height: 28 }} />
            </View>
          ) : (
            <CastTap />
          )}
          <Tap icon={playing ? 'pause.fill' : 'play.fill'} size={26} label={playing ? tr('Pause') : tr('Play')} onPress={onToggle} />
        </Pressable>
      </Animated.View>
      <Animated.View style={{ position: 'absolute', top, left: 0, right: 0, bottom: 0, backgroundColor: '#2a1616', borderTopLeftRadius: 18, borderTopRightRadius: 18, transform: [{ translateY: y }] }}>
        <View {...ctl.pan.panHandlers}>
          <View style={{ alignItems: 'center', paddingTop: 10 }}>
            <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,.35)' }} />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 24, paddingRight: 12, height: 56 }}>
            <Text accessibilityRole="header" style={{ color: WHITE, fontSize: 24, fontWeight: '700', flex: 1 }}>{tr('Related')}</Text>
            <Tap icon="xmark" label={tr('Close')} onPress={ctl.close} />
          </View>
          <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,.2)' }} />
        </View>
        {loading ? (
          <ActivityIndicator color={WHITE} style={{ marginTop: 40 }} />
        ) : error ? (
          <Pressable onPress={reload} style={{ alignItems: 'center', marginTop: 40, gap: 8 }} accessibilityRole="button">
            <Text style={{ color: DIM }}>{tr('Couldn’t load related music')}</Text>
            <Text style={{ color: WHITE, fontWeight: '700' }}>{tr('Try again')}</Text>
          </Pressable>
        ) : (
          <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 30 }}>
            {shown.length ? (
              shown.map((sh, i) => (isSongShelf(sh) ? <SongPages key={i} shelf={sh} /> : <View key={i} style={{ marginTop: 8 }}><ShelfView shelf={sh} /></View>))
            ) : (
              <Text style={{ color: DIM, textAlign: 'center', marginTop: 40 }}>{tr('Nothing related found.')}</Text>
            )}
          </ScrollView>
        )}
      </Animated.View>
    </View>
  );
}

const isSongShelf = (sh: Shelf) => sh.items.length > 0 && sh.items.every((i) => i.kind === 'song' || i.kind === 'video');

/** "You might also like": pages of four songs that peek at the next page, each with Play next. */
function SongPages({ shelf }: { shelf: Shelf }) {
  const { width } = useWindowDimensions();
  const tracks = shelf.items.map(itemToTrack);
  const page = width - 48;
  const cols: Track[][] = [];
  for (let i = 0; i < tracks.length; i += 4) cols.push(tracks.slice(i, i + 4));
  return (
    <View style={{ marginTop: 18 }}>
      <Text accessibilityRole="header" style={{ color: WHITE, fontSize: 24, fontWeight: '700', paddingHorizontal: 24, marginBottom: 8 }}>{shelf.title}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={page} decelerationRate="fast" contentContainerStyle={{ paddingLeft: 24 }}>
        {cols.map((col, ci) => (
          <View key={ci} style={{ width: page }}>
            {col.map((t) => (
              <Pressable
                key={t.id}
                onPress={() => playQueue(tracks, Math.max(0, tracks.findIndex((x) => x.id === t.id)), shelf.title)}
                onLongPress={() => openActions(t)}
                accessibilityLabel={`${t.title}, ${artistNames(t.artists)}`}
                style={({ pressed }) => ({ height: 84, flexDirection: 'row', alignItems: 'center', gap: 16, paddingRight: 12, opacity: pressed ? 0.7 : 1 })}>
                <Image source={{ uri: t.thumb }} style={{ width: 64, height: 64, borderRadius: 4 }} contentFit="cover" />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ color: WHITE, fontSize: 17, fontWeight: '600' }} numberOfLines={2}>{t.title}</Text>
                  <Text style={{ color: DIM, fontSize: 15, marginTop: 2 }} numberOfLines={1}>{artistNames(t.artists)}</Text>
                </View>
                <Pressable onPress={() => addToQueue([t], true)} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr('Play {title} next', { title: t.title })} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="text.line.first.and.arrowtriangle.forward" size={24} color={WHITE} />
                </Pressable>
              </Pressable>
            ))}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

/* ---------- queue panel ---------- */

function QueuePanel({ cur, active, pan, bottom }: { cur: Track; active: boolean; pan: object; bottom: number }) {
  const cursor = usePlayer((s) => s.cursor);
  const title = usePlayer((s) => s.queueTitle);
  const seed = usePlayer((s) => s.queue[s.order[0]]?.id ?? s.current?.id);
  usePlayer((s) => s.order); // re-render on reorder
  const list = upcoming().filter((x) => x.pos >= cursor);
  const [picked, setPicked] = useState<{ seed?: string; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const { data: mixes } = useLoad(() => (active && seed ? queueMixes(seed) : Promise.resolve(null)), [active && seed]);
  const chips = (mixes?.chips ?? []).filter((c) => c.label);
  const selected = picked?.seed === seed ? picked.label : chips.find((c) => c.selected)?.label;

  const pick = (c: QueueChip) => {
    if (!seed || busy) return;
    setPicked({ seed, label: c.label });
    setBusy(true);
    chipQueue(seed, c)
      .then((r) => replaceUpcoming(r.tracks))
      .catch(() => Alert.alert(tr('Queue'), tr('Could not load this mix.')))
      .finally(() => setBusy(false));
  };

  return (
    <View style={{ flex: 1 }}>
      <View {...pan} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 24, paddingTop: 6, paddingBottom: 10 }}>
        <Text style={{ color: WHITE, fontSize: 22, fontWeight: '700', flex: 1 }} numberOfLines={1}>{title || tr('Up next')}</Text>
        <Pressable onPress={() => openPlaylistPicker(list.map((x) => x.track))} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr('Save queue to a playlist')}>
          <Icon name="text.badge.plus" size={24} color={WHITE} />
        </Pressable>
      </View>
      {chips.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 24, paddingBottom: 12 }}>
          {chips.map((c) => {
            const on = c.label === selected;
            return (
              <Pressable key={c.label} onPress={() => pick(c)} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ height: 38, paddingHorizontal: 16, borderRadius: 10, justifyContent: 'center', backgroundColor: on ? WHITE : CHIP }}>
                <Text style={{ color: on ? '#000' : WHITE, fontSize: 15, fontWeight: '600' }}>{c.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
      {busy ? <ActivityIndicator color={WHITE} style={{ marginVertical: 8 }} /> : null}
      <FlatList
        data={list}
        keyExtractor={(x) => `${x.track.id}:${x.pos}`}
        scrollEnabled={!dragging}
        contentInsetAdjustmentBehavior="never"
        getItemLayout={(_, i) => ({ length: ROW, offset: ROW * i, index: i })}
        contentContainerStyle={{ paddingBottom: bottom + 24 }}
        renderItem={({ item }) => (
          <QueueRow
            track={item.track}
            pos={item.pos}
            now={item.track.id === cur.id && item.pos === cursor}
            first={cursor + 1}
            last={cursor + list.length - 1}
            onDrag={setDragging}
          />
        )}
      />
    </View>
  );
}

function QueueRow({ track, pos, now, first, last, onDrag }: { track: Track; pos: number; now: boolean; first: number; last: number; onDrag: (on: boolean) => void }) {
  const [dy] = useState(() => new Animated.Value(0));
  const [lift, setLift] = useState(false);
  const [pan] = useState(() => {
    let bounds = { pos: 0, first: 0, last: 0 };
    const r = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => { setLift(true); onDrag(true); },
      onPanResponderMove: (_, g) => dy.setValue(g.dy),
      onPanResponderRelease: (_, g) => {
        const to = Math.min(bounds.last, Math.max(bounds.first, bounds.pos + Math.round(g.dy / ROW)));
        dy.setValue(0);
        setLift(false);
        onDrag(false);
        if (to !== bounds.pos) moveInQueue(bounds.pos, to);
      },
      onPanResponderTerminate: () => { dy.setValue(0); setLift(false); onDrag(false); },
    });
    return { r, set: (b: typeof bounds) => { bounds = b; } };
  });
  pan.set({ pos, first, last });

  return (
    <Animated.View style={{ height: ROW, zIndex: lift ? 10 : 0, transform: [{ translateY: dy }], backgroundColor: lift ? 'rgba(60,40,40,.96)' : 'transparent' }}>
      <Pressable
        onPress={() => !now && skipTo(pos)}
        onLongPress={() => openActions(track)}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 16, paddingLeft: 24, paddingRight: 8 }}
        accessibilityLabel={`${track.title}, ${artistNames(track.artists)}${now ? ', now playing' : ''}`}>
        <View>
          <Image source={{ uri: track.thumb }} style={{ width: 56, height: 56, borderRadius: 4 }} contentFit="cover" />
          {now ? (
            <View style={[StyleSheet.absoluteFill, { borderRadius: 4, backgroundColor: 'rgba(0,0,0,.5)', alignItems: 'center', justifyContent: 'center' }]}>
              <Icon name="waveform" size={22} color={WHITE} />
            </View>
          ) : null}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: WHITE, fontSize: 17, fontWeight: '600' }} numberOfLines={1}>{track.title}</Text>
          <Text style={{ color: DIM, fontSize: 15, marginTop: 2 }} numberOfLines={1}>
            {artistNames(track.artists)}
            {track.duration ? ` • ${fmtTime(track.duration)}` : ''}
          </Text>
        </View>
        {now ? (
          <View style={{ width: 48 }} />
        ) : (
          <View {...pan.r.panHandlers} accessibilityRole="adjustable" accessibilityLabel={tr('Reorder {title}', { title: track.title })} style={{ width: 48, height: ROW, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="line.3.horizontal" size={24} color={WHITE} />
          </View>
        )}
      </Pressable>
    </Animated.View>
  );
}
