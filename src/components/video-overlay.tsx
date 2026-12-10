import { useEvent, useEventListener } from 'expo';
import { Image } from 'expo-image';
import { router, useSegments } from 'expo-router';
import { useVideoPlayer, VideoView, type SubtitleTrack, type VideoPlayer, type VideoSize } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, AppState, BackHandler, Easing, PanResponder, Platform, Pressable, ScrollView, Share, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CommentsPanel } from '@/app/comments';
import { openPlaylistPicker } from '@/components/media';
import { useTrack } from '@/components/scrubber';
import { Text } from '@/components/text';
import { Icon } from '@/components/ui';
import { C } from '@/constants/theme';
import { useLoad } from '@/lib/hooks';
import { useTiltFullscreen } from '@/lib/tilt-fullscreen';
import { playRadio, reclaimNowPlaying, usePlayer, yieldToVideo } from '@/lib/player';
import { useSettings } from '@/lib/settings';
import type { Track } from '@/lib/types';
import { closeVideo, loadHls, openVideoById, pinnedPlaylist, qualities, qualityOf, setVideoMini, useVideo, videoControl } from '@/lib/video';
import { canHostHls } from '@/lib/hls-host';
import { rateVideo, resolveStream, videoInfo, watchPage, ytSubscribe, type RelatedVideo } from '@/lib/yt/client';

import { tr } from '@/lib/i18n';
import { openPage } from '@/lib/tab-chrome';
const BG = '#0f0f0f';
const MINI_H = 58;
/**
 * iOS has a system tab bar whose bottom accessory holds the mini player, so there the collapsed
 * video hands its mini bar to that accessory (VideoAccessory) and the sheet fades out (the player
 * keeps playing). Android docks this sheet's own mini bar above the custom tab bar.
 */
const NATIVE_DOCK = Platform.OS === 'ios';
const clock = (s: number) => {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60).toString().padStart(2, '0');
  return h ? `${h}:${m.toString().padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};
const compact = (n?: number) => (n == null ? '' : Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n).toLowerCase());
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

// The native player is changed through these, outside render (React Compiler treats hook values as immutable).
const setTime = (pl: VideoPlayer, s: number) => { pl.currentTime = s; };
const setSubtitle = (pl: VideoPlayer, t: SubtitleTrack | null) => { pl.subtitleTrack = t; };
const setMaxRes = (pl: VideoPlayer, r: VideoSize | null) => { pl.maxResolution = r; };

const needSignIn = (what: string) =>
  Alert.alert(tr('Sign in to YouTube'), tr('{what} needs your YouTube account. Everything else works without one.', { what: what }), [
    { text: tr('Not now'), style: 'cancel' },
    { text: tr('Sign in'), onPress: () => router.push('/sign-in') },
  ]);

/** Lives above the navigator: the video keeps playing while it is a mini bar and you browse. */
export function VideoOverlay() {
  const open = useVideo((s) => !!s.id);
  return open ? <Watch /> : null;
}

/** YouTube-style watch page that drags down into a mini player above the tab bar. */
function Watch() {
  const v = useVideo();
  const id = v.id!;
  const mini = v.mini;
  const insets = useSafeAreaInsets();
  const { width: W, height: H } = useWindowDimensions();
  const videoH = Math.round((W * 9) / 16);
  const miniW = Math.round((MINI_H * 16) / 9);
  // Same slot as the music mini player: above the floating tab bar on the tabs, and at the bottom
  // (above the navigation bar) on stacked screens like an artist page, which have no tab bar.
  const onTabs = useSegments()[0] === '(tabs)';
  const dockTop = onTabs ? H - Math.max(18, insets.bottom + 6) - 64 - 10 - MINI_H : H - Math.max(18, insets.bottom + 10) - MINI_H;
  const view = useRef<VideoView>(null);
  const scroll = useRef<{ scrollTo: (o: { y: number; animated?: boolean }) => void } | null>(null);
  const signedIn = useSettings((s) => !!s.signedInName);

  // ── drag between full (0) and mini (1) ──
  const [prog] = useState(() => new Animated.Value(0));
  const [ctl] = useState(() => {
    const box = { dock: 1, mini: false, hide: () => {} };
    const go = (to: 0 | 1) => {
      Animated.timing(prog, { toValue: to, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
      setVideoMini(to === 1);
    };
    const clamp = (x: number) => Math.min(1, Math.max(0, x));
    const pan = PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) =>
        box.mini ? g.dy < -8 && Math.abs(g.dy) > Math.abs(g.dx) : g.dy > 10 && g.dy > Math.abs(g.dx) * 1.3,
      onPanResponderGrant: () => box.hide(),
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => prog.setValue(clamp((box.mini ? 1 : 0) + g.dy / box.dock)),
      onPanResponderRelease: (_, g) => {
        if (box.mini) go(g.dy < -50 || g.vy < -0.5 ? 0 : 1);
        else go(g.dy > 110 || g.vy > 0.8 ? 1 : 0);
      },
      onPanResponderTerminate: () => go(box.mini ? 1 : 0),
    });
    return { pan, go, sync: (dock: number, m: boolean, hide: () => void) => Object.assign(box, { dock, mini: m, hide }) };
  });

  // External changes (a new video opened while mini) animate too.
  useEffect(() => {
    Animated.timing(prog, { toValue: mini ? 1 : 0, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [mini, prog]);

  // Android back: full → mini; mini → normal back.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (mini) return false;
      ctl.go(1);
      return true;
    });
    return () => sub.remove();
  }, [mini, ctl]);

  // ── data ──
  const { data: info, error: streamErr, reload: retry } = useLoad(() => videoInfo(id), [id]);
  const { data: page } = useLoad(() => watchPage(id), [id]);
  const { data: hls } = useLoad(() => (info?.hls ? loadHls(info.hls) : Promise.resolve(null)), [info?.hls]);

  const player = useVideoPlayer(null, (pl) => {
    pl.showNowPlayingNotification = true; // lock screen and Dynamic Island follow the video
    pl.staysActiveInBackground = true;
    pl.timeUpdateEventInterval = 0.5;
    pl.allowsExternalPlayback = true;
  });
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const { status, error: playErr } = useEvent(player, 'statusChange', { status: player.status, error: undefined as { message: string } | undefined });
  const { currentTime, bufferedPosition } = useEvent(player, 'timeUpdate', { currentTime: 0, currentLiveTimestamp: null, currentOffsetFromLive: null, bufferedPosition: 0 });
  const [ended, setEnded] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);
  const [pinned, setPinned] = useState<number | null>(null);
  // Android picture in picture shrinks the whole app window, so while it is on only the video is drawn.
  const [pip, setPip] = useState(false);
  // Full screen has no room for our own controls, so the system player's take over there: back/Done,
  // play/pause, seek bar, skip, PiP and AirPlay. Inline, ours are drawn instead.
  const [full, setFull] = useState(false);
  const playingBeforeFull = useRef(false);
  const pipA = pip && Platform.OS === 'android';
  // Android: a route's form sheet would open underneath this overlay, so comments open inline here.
  const [showComments, setShowComments] = useState(false);
  useEffect(() => {
    if (!showComments) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setShowComments(false);
      return true;
    });
    return () => sub.remove();
  }, [showComments]);
  const openComments = () => (Platform.OS === 'android' ? setShowComments(true) : router.push({ pathname: '/comments', params: { id } }));
  // Leaving the app while a video plays: float it in picture in picture. iOS's automatic start
  // misses inline custom-controls players, so ask for it as the app goes inactive.
  useEffect(() => {
    // Android enters by itself (startsPictureInPictureAutomatically); asking once the app is already
    // in the background fails there.
    if (Platform.OS !== 'ios') return;
    const sub = AppState.addEventListener('change', (s) => {
      if ((s === 'inactive' || s === 'background') && player.playing) {
        view.current?.startPictureInPicture().catch(() => {
          /* PiP unsupported here (older Android, or disabled) */
        });
      }
    });
    return () => sub.remove();
  }, [player]);
  useEffect(() => {
    videoControl.toggle = () => (player.playing ? player.pause() : player.play());
    return () => {
      videoControl.toggle = () => {};
    };
  }, [player]);

  // Music steps aside while a video is open and gets the lock screen back when it closes.
  useEffect(() => {
    yieldToVideo();
    return () => reclaimNowPlaying();
  }, []);

  // Music started while a video is open (an album, playlist, search result, the queue, the lock
  // screen…) wins: the video closes, so the music mini player shows instead of hiding under the
  // video's. A new song closes it at once; resuming the same song counts once the video has settled,
  // so the pause that opening a video causes isn't mistaken for it.
  useEffect(() => {
    const opened = Date.now();
    return usePlayer.subscribe((s, prev) => {
      const picked = !!s.current && s.current.id !== prev.current?.id;
      const resumed = s.playing && !prev.playing && Date.now() - opened > 1500;
      if (picked || resumed) closeVideo();
    });
  }, []);

  const meta = (title?: string, artist?: string, artwork?: string) => ({ title: title || v.title || '', artist: artist || v.author || '', artwork: artwork || v.thumb || undefined });

  // Load the stream: adaptive HLS first; if the player refuses it, the single-file stream once.
  const fallback = useRef({ tried: false, for: '' });
  const fallBack = () => {
    if (fallback.current.tried) {
      setGaveUp(true);
      return;
    }
    fallback.current.tried = true;
    setPinned(null);
    resolveStream(id, 'high', true)
      .then((s) => player.replaceAsync({ uri: s.url, contentType: 'progressive', metadata: meta(info?.title, info?.author, info?.thumb) }))
      .then(() => player.play())
      .catch(() => setGaveUp(true));
  };
  useEffect(() => {
    if (!info) return;
    const uri = info.hls ?? info.file;
    if (!uri) return;
    fallback.current = { tried: !info.hls, for: id };
    player
      .replaceAsync({ uri, contentType: info.hls ? 'hls' : 'progressive', metadata: meta(info.title, info.author, info.thumb) })
      .then(() => player.play())
      .catch(() => {});
    // A stream that never becomes ready (no error either) falls back instead of spinning forever.
    const stall = setTimeout(() => {
      if (fallback.current.for === id && !fallback.current.tried && player.status !== 'readyToPlay') {
        console.warn(`[video] stream for ${id} did not start; using the single-file stream`);
        fallBack();
      }
    }, 15_000);
    return () => clearTimeout(stall);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info, player]);
  useEffect(() => {
    if (status !== 'error' || fallback.current.for !== id) return;
    void Promise.resolve().then(fallBack);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const related = page?.related ?? [];
  const openVideo = (r: { id: string; title: string; channel?: string; thumb?: string }) => {
    setEnded(false);
    setGaveUp(false);
    setPinned(null);
    scroll.current?.scrollTo({ y: 0, animated: false });
    openVideoById({ id: r.id, title: r.title, author: r.channel, thumb: r.thumb });
  };
  useEventListener(player, 'playToEnd', () => {
    if (related[0]) openVideo(related[0]);
    else setEnded(true);
  });

  // Controls: shown on tap, hidden after 3 s of playback. Double tap left/right seeks 10 s.
  const [controls, setControls] = useState(true);
  const [poke, setPoke] = useState(0);
  useEffect(() => {
    if (!controls || !isPlaying) return;
    const t = setTimeout(() => setControls(false), 3000);
    return () => clearTimeout(t);
  }, [controls, isPlaying, poke]);
  ctl.sync(dockTop, mini, () => setControls(false));
  const touch = () => setPoke((n) => n + 1);
  const lastTap = useRef({ t: 0, side: 0 });
  const onVideoTap = (x: number) => {
    if (mini) return ctl.go(0);
    const side = x < W / 3 ? -1 : x > (W * 2) / 3 ? 1 : 0;
    const now = Date.now();
    if (side && lastTap.current.side === side && now - lastTap.current.t < 300) {
      player.seekBy(side * 10);
      lastTap.current = { t: 0, side: 0 };
      setControls(true);
      touch();
      return;
    }
    lastTap.current = { t: now, side };
    setControls((c) => !c);
    touch();
  };

  // Only a stream that has started and has no known length is live; a loading VOD is not.
  const live = player.isLive && status === 'readyToPlay' && !info?.duration;
  const duration = player.duration || info?.duration || 0;
  const vsize = player.videoTrack?.size;
  const height = vsize?.height ? qualityOf(vsize.width, vsize.height) : undefined;
  const vertical = !!vsize && vsize.height > vsize.width;
  // Sideways phone → full screen (only while the watch page is open, not as a mini bar).
  useTiltFullscreen(view, !mini && status === 'readyToPlay' && !vertical);
  const levels = hls ? qualities(hls) : [];
  const quality = pinned ? `${pinned}p` : height ? `Auto (${height}p)` : 'Auto';
  const subs = player.availableSubtitleTracks;
  const failed = !!streamErr || gaveUp;
  const loading = !failed && (!info || status === 'loading' || status === 'idle');
  useEffect(() => {
    useVideo.setState({ playing: isPlaying, loading });
  }, [isPlaying, loading]);

  const switchTo = (uri: string, h: number | null) => {
    const at = player.currentTime;
    setPinned(h);
    setMaxRes(player, null);
    player
      .replaceAsync({ uri, contentType: 'hls', metadata: meta(info?.title, info?.author, info?.thumb) })
      .then(() => {
        setTime(player, at);
        player.play();
      })
      .catch(() => {});
  };
  const settingsMenu = () => {
    touch();
    if (!hls || !info?.hls || fallback.current.tried || !canHostHls) {
      Alert.alert(tr('Quality'), fallback.current.tried ? tr('This video plays in one quality (360p).') : tr('Picked automatically for your connection.'));
      return;
    }
    const master = info.hls;
    Alert.alert(tr('Quality'), tr('Now: {quality}', { quality: quality }), [
      { text: tr('Auto (recommended)'), onPress: () => switchTo(master, null) },
      ...levels.slice(0, 7).map((h) => ({ text: `${h}p${h >= 720 ? ' HD' : ''}${pinned === h ? '  ✓' : ''}`, onPress: () => void pinnedPlaylist(hls, id, h).then((uri) => switchTo(uri, h)).catch(() => {}) })),
      { text: tr('Cancel'), style: 'cancel' as const },
    ]);
  };

  const title = page?.title || info?.title || v.title || '';
  const channel = page?.channel.name || info?.author || v.author || '';
  const track: Track = { id, title, artists: [{ name: channel, id: page?.channel.id }], thumb: info?.thumb || v.thumb || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, isVideo: true };
  const asAudio = () => {
    player.pause();
    closeVideo();
    playRadio(track);
  };

  const [rating, setRating] = useState<'like' | 'dislike' | 'none'>('none');
  const rate = (r: 'like' | 'dislike') => {
    if (!signedIn) return needSignIn(r === 'like' ? tr('Liking videos') : tr('Disliking videos'));
    const nextR = rating === r ? 'none' : r;
    const before = rating;
    setRating(nextR);
    rateVideo(id, nextR).catch(() => setRating(before));
  };
  const [subscribed, setSubscribed] = useState(false);
  const subscribe = () => {
    if (!signedIn) return needSignIn('Subscribing');
    const cid = page?.channel.id;
    if (!cid) return;
    const on = !subscribed;
    setSubscribed(on);
    ytSubscribe(cid, on).catch(() => setSubscribed(!on));
  };
  const more = () =>
    Alert.alert(title, undefined, [
      { text: tr('Play as audio'), onPress: asAudio },
      { text: tr('Save to playlist'), onPress: () => openPlaylistPicker([track]) },
      { text: tr('Share'), onPress: () => Share.share({ message: `https://youtu.be/${id}` }) },
      { text: tr('Cancel'), style: 'cancel' },
    ]);
  const [showDesc, setShowDesc] = useState(false);
  const likes = page?.likes != null ? `${compact(page.likes)} likes` : '';

  // ── animated geometry ──
  const top = prog.interpolate({ inputRange: [0, 1], outputRange: [0, dockTop] });
  const side = prog.interpolate({ inputRange: [0, 1], outputRange: [0, 12] });
  const sheetH = prog.interpolate({ inputRange: [0, 1], outputRange: [H, MINI_H] });
  const radius = prog.interpolate({ inputRange: [0, 1], outputRange: [0, 16] });
  const padTop = prog.interpolate({ inputRange: [0, 1], outputRange: [insets.top, 0] });
  const headH = prog.interpolate({ inputRange: [0, 1], outputRange: [videoH, MINI_H] });
  const vidW = prog.interpolate({ inputRange: [0, 1], outputRange: [W, miniW] });
  const bodyOp = prog.interpolate({ inputRange: [0, 0.35], outputRange: [1, 0], extrapolate: 'clamp' });
  const miniOp = prog.interpolate({ inputRange: [0.6, 1], outputRange: [0, 1], extrapolate: 'clamp' });
  const sheetOp = NATIVE_DOCK ? prog.interpolate({ inputRange: [0, 0.75, 1], outputRange: [1, 1, 0], extrapolate: 'clamp' }) : 1;

  return (
    <View pointerEvents={mini && NATIVE_DOCK ? 'none' : 'box-none'} style={[StyleSheet.absoluteFill, { zIndex: pipA ? 5000 : 50, elevation: pipA ? 5000 : 50 }]}>
      <Animated.View style={pipA ? { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#000' } : { position: 'absolute', top, left: side, right: side, height: sheetH, borderRadius: radius, overflow: 'hidden', backgroundColor: mini ? '#1c1c1f' : BG, paddingTop: padTop, opacity: sheetOp }}>
        {/* ── Head: the video (and, collapsed, the mini bar) ── */}
        <Animated.View {...ctl.pan.panHandlers} style={pipA ? { flex: 1 } : { height: headH, flexDirection: 'row', alignItems: 'center' }}>
          <Animated.View style={pipA ? { flex: 1, backgroundColor: '#000' } : { width: vidW, height: headH, backgroundColor: '#000' }}>
            {loading || failed ? <Image source={{ uri: v.thumb || `https://i.ytimg.com/vi/${id}/hqdefault.jpg` }} style={[StyleSheet.absoluteFill, { opacity: 0.45 }]} contentFit="cover" /> : null}
            <VideoView ref={view} player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={full} allowsPictureInPicture startsPictureInPictureAutomatically onPictureInPictureStart={() => setPip(true)} onPictureInPictureStop={() => setPip(false)} fullscreenOptions={{ enable: true, orientation: vertical ? 'portrait' : 'landscape', autoExitOnRotate: !vertical }} onFullscreenEnter={() => { playingBeforeFull.current = player.playing; setFull(true); }} onFullscreenExit={() => { setFull(false); if (playingBeforeFull.current) player.play(); }} />

            {pipA ? null : mini ? (
              <Pressable style={StyleSheet.absoluteFill} onPress={() => ctl.go(0)} accessibilityLabel={tr('Expand video')} />
            ) : failed ? (
              <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', gap: 12, padding: 20 }]}>
                <Text style={{ color: '#fff', fontSize: 15, fontWeight: '700', textAlign: 'center' }}>{tr('This video can’t play right now')}</Text>
                <Text style={{ color: 'rgba(255,255,255,.7)', fontSize: 12, textAlign: 'center' }} numberOfLines={2}>{streamErr ? message(streamErr) : playErr?.message ?? tr('The stream was refused.')}</Text>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <Pill label={tr('Retry')} onPress={() => { fallback.current = { tried: false, for: '' }; setGaveUp(false); retry(); }} />
                  <Pill label={tr('Play as audio')} onPress={asAudio} dark />
                </View>
              </View>
            ) : (
              <Pressable style={StyleSheet.absoluteFill} onPress={(e) => onVideoTap(e.nativeEvent.locationX)} accessibilityLabel={controls ? tr('Hide controls') : tr('Show controls')}>
                {controls || ended || loading ? (
                  <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,.42)' }]}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 10, paddingTop: 8 }}>
                      <Bare icon="chevron.down" size={22} label={tr('Minimise video')} onPress={() => ctl.go(1)} />
                      <View style={{ flex: 1 }} />
                      {subs.length ? <Bare icon={player.subtitleTrack ? 'captions.bubble.fill' : 'captions.bubble'} label={tr('Captions')} onPress={() => { touch(); setSubtitle(player, player.subtitleTrack ? null : subs[0]); }} /> : null}
                      <Bare icon="pip.enter" label={tr('Picture in picture')} onPress={() => view.current?.startPictureInPicture().catch(() => Alert.alert(tr('Picture in picture'), tr('Not available on this device.')))} />
                      <Bare icon="gearshape.fill" label={tr('Quality, {quality}', { quality: quality })} onPress={settingsMenu} />
                      <Bare icon="xmark" label={tr('Close video')} onPress={closeVideo} />
                    </View>
                    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 44 }}>
                      {loading ? (
                        <ActivityIndicator color="#fff" size="large" />
                      ) : (
                        <>
                          <Bare icon="gobackward.10" size={26} label={tr('Back 10 seconds')} onPress={() => { touch(); player.seekBy(-10); }} />
                          <Pressable onPress={() => { touch(); if (ended) { setEnded(false); player.replay(); } else if (isPlaying) player.pause(); else player.play(); }} accessibilityRole="button" accessibilityLabel={ended ? tr('Replay') : isPlaying ? tr('Pause') : tr('Play')} style={st.big}>
                            <Icon name={ended ? 'arrow.triangle.2.circlepath' : isPlaying ? 'pause.fill' : 'play.fill'} size={30} color="#fff" />
                          </Pressable>
                          {related[0] ? <Bare icon="forward.fill" size={24} label={tr('Next video')} onPress={() => openVideo(related[0])} /> : <Bare icon="goforward.10" size={26} label={tr('Forward 10 seconds')} onPress={() => { touch(); player.seekBy(10); }} />}
                        </>
                      )}
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingBottom: 14 }}>
                      {live ? (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#ff3b30' }} />
                          <Text style={st.time}>{tr('LIVE')}</Text>
                        </View>
                      ) : (
                        <Text style={st.time}>{clock(currentTime)} <Text style={[st.time, { color: 'rgba(255,255,255,.7)' }]}>/ {clock(duration)}</Text></Text>
                      )}
                      <View style={{ flex: 1 }} />
                      <Bare icon="arrow.up.left.and.arrow.down.right" size={18} label={tr('Full screen')} onPress={() => { setFull(true); view.current?.enterFullscreen().catch(() => setFull(false)); }} />
                    </View>
                  </View>
                ) : null}
              </Pressable>
            )}
          </Animated.View>

          {/* Mini bar (Android): title, play/pause, close. On iOS the tab-bar accessory shows it. */}
          <Animated.View pointerEvents={mini && !NATIVE_DOCK ? 'auto' : 'none'} style={{ flex: 1, height: MINI_H, opacity: miniOp, flexDirection: 'row', alignItems: 'center', display: pipA ? 'none' : 'flex' }}>
            <Pressable onPress={() => ctl.go(0)} style={{ flex: 1, minWidth: 0, paddingHorizontal: 10 }} accessibilityRole="button" accessibilityLabel={tr('Expand {title}', { title: title })}>
              <Text style={{ color: '#fff', fontSize: 14, fontWeight: '700' }} numberOfLines={1}>{title}</Text>
              <Text style={{ color: 'rgba(255,255,255,.6)', fontSize: 12 }} numberOfLines={1}>{channel}</Text>
            </Pressable>
            <Pressable onPress={() => (isPlaying ? player.pause() : player.play())} hitSlop={8} accessibilityRole="button" accessibilityLabel={isPlaying ? tr('Pause') : tr('Play')} style={{ padding: 8 }}>
              {loading ? <ActivityIndicator color="#fff" /> : <Icon name={isPlaying ? 'pause.fill' : 'play.fill'} size={22} color="#fff" />}
            </Pressable>
            <Pressable onPress={closeVideo} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr('Close video')} style={{ padding: 8, marginRight: 6 }}>
              <Icon name="xmark" size={20} color="#fff" />
            </Pressable>
          </Animated.View>
          {mini && !pipA && !live && duration ? (
            <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, backgroundColor: 'rgba(255,255,255,.15)' }}>
              <View style={{ width: `${Math.min(100, (currentTime / duration) * 100)}%`, height: 2, backgroundColor: '#ff0033' }} />
            </View>
          ) : null}
        </Animated.View>

        {/* ── Body ── */}
        <Animated.View pointerEvents={mini ? 'none' : 'auto'} style={{ flex: 1, opacity: bodyOp, display: pipA ? 'none' : 'flex' }}>
          {!live && !failed ? <SeekLine position={currentTime} buffered={bufferedPosition} duration={duration} active={controls} onSeek={(s) => { touch(); setEnded(false); setTime(player, s); }} /> : null}
          <ScrollView ref={scroll as never} contentContainerStyle={{ paddingBottom: insets.bottom + 30 }}>
            <Pressable onPress={() => setShowDesc(!showDesc)} style={{ paddingHorizontal: 16, paddingTop: 14 }} accessibilityRole="button" accessibilityLabel={tr('Show description')}>
              <Text style={{ color: '#fff', fontSize: 20, fontWeight: '800', letterSpacing: -0.3, lineHeight: 26 }} numberOfLines={showDesc ? undefined : 2}>{title || ' '}</Text>
              <Text style={{ color: 'rgba(255,255,255,.62)', fontSize: 13, marginTop: 6 }} numberOfLines={showDesc ? undefined : 1}>
                {[likes, page?.views, page?.ago].filter(Boolean).join('   ')}
                {'  '}
                <Text style={{ color: '#fff', fontWeight: '700' }}>{showDesc ? tr('less') : tr('more')}</Text>
              </Text>
              {showDesc && page?.description ? <Text style={{ color: 'rgba(255,255,255,.85)', fontSize: 14, lineHeight: 20, marginTop: 10, backgroundColor: 'rgba(255,255,255,.08)', borderRadius: 12, padding: 12 }} selectable>{page.description}</Text> : null}
            </Pressable>

            <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, marginTop: 16, gap: 10 }}>
              <Pressable
                onPress={() => {
                  const cid = page?.channel.id;
                  if (!cid) return;
                  ctl.go(1);
                  openPage({ pathname: '/artist/[id]', params: { id: cid } });
                }}
                accessibilityRole="button"
                accessibilityLabel={tr('Channel {channel}', { channel: channel })}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 }}>
                {page?.channel.avatar ? <Image source={{ uri: page.channel.avatar }} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#272727' }} /> : <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#272727' }} />}
                <View style={{ flexShrink: 1 }}>
                  <Text style={{ color: '#fff', fontSize: 15, fontWeight: '700' }} numberOfLines={1}>{channel}</Text>
                  {page?.channel.subscribers ? <Text style={{ color: 'rgba(255,255,255,.6)', fontSize: 12 }} numberOfLines={1}>{page.channel.subscribers}</Text> : null}
                </View>
              </Pressable>
              <Pressable onPress={subscribe} accessibilityRole="button" style={({ pressed }) => [st.subscribe, subscribed && { backgroundColor: '#272727' }, { opacity: pressed ? 0.75 : 1 }]}>
                <Text style={{ color: subscribed ? '#fff' : '#0f0f0f', fontSize: 14, fontWeight: '700' }}>{subscribed ? tr('Subscribed') : tr('Subscribe')}</Text>
              </Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16, marginTop: 14 }}>
              <Action icon={rating === 'like' ? 'hand.thumbsup.fill' : 'hand.thumbsup'} label={page?.likes != null ? compact(page.likes + (rating === 'like' ? 1 : 0)) : tr('Like')} onPress={() => rate('like')} />
              <Action icon={rating === 'dislike' ? 'hand.thumbsdown.fill' : 'hand.thumbsdown'} label="" a11y="Dislike" onPress={() => rate('dislike')} />
              <Action icon="arrowshape.turn.up.right" label={tr('Share')} onPress={() => Share.share({ message: `https://youtu.be/${id}` })} />
              <Action icon="music.note" label={tr('Audio')} onPress={asAudio} />
              <Action icon="text.append" label={tr('Save')} onPress={() => openPlaylistPicker([track])} />
              <Action icon="ellipsis" label="" a11y="More" onPress={more} />
            </ScrollView>

            {page?.comments ? (
              <Pressable onPress={openComments} style={({ pressed }) => [st.card, { opacity: pressed ? 0.8 : 1 }]} accessibilityRole="button" accessibilityLabel={tr('Open comments')}>
                <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>
                  {tr('Comments') + '  '}<Text style={{ color: 'rgba(255,255,255,.6)', fontWeight: '500' }}>{page.comments.count ?? ''}</Text>
                </Text>
                {page.comments.first ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 }}>
                    {page.comments.first.avatar ? <Image source={{ uri: page.comments.first.avatar }} style={{ width: 26, height: 26, borderRadius: 13 }} /> : <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: '#0d9488' }} />}
                    <Text style={{ color: '#fff', fontSize: 14, flex: 1 }} numberOfLines={2}>{page.comments.first.text}</Text>
                  </View>
                ) : null}
              </Pressable>
            ) : null}

            {!page ? <ActivityIndicator color={C.roseSoft} style={{ marginTop: 24 }} /> : null}
            {related.map((r) => (
              <RelatedCard
                key={r.id}
                v={r}
                width={W}
                onPress={() => openVideo(r)}
                onMore={() =>
                  Alert.alert(r.title, undefined, [
                    { text: tr('Play as audio'), onPress: () => { player.pause(); closeVideo(); playRadio({ id: r.id, title: r.title, artists: [{ name: r.channel }], thumb: r.thumb ?? '', isVideo: true }); } },
                    { text: tr('Share'), onPress: () => Share.share({ message: `https://youtu.be/${r.id}` }) },
                    { text: tr('Cancel'), style: 'cancel' },
                  ])
                }
              />
            ))}
          </ScrollView>
          {showComments && !mini ? (
            <View style={[StyleSheet.absoluteFill, { borderTopLeftRadius: 16, borderTopRightRadius: 16, overflow: 'hidden' }]}>
              <CommentsPanel id={id} inline onClose={() => setShowComments(false)} />
            </View>
          ) : null}
        </Animated.View>
      </Animated.View>
    </View>
  );
}

function RelatedCard({ v, width, onPress, onMore }: { v: RelatedVideo; width: number; onPress: () => void; onMore: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => ({ marginTop: 18, opacity: pressed ? 0.85 : 1 })} accessibilityRole="button" accessibilityLabel={tr('Play {title}', { title: v.title })}>
      <View style={{ width, height: Math.round((width * 9) / 16), backgroundColor: '#272727' }}>
        <Image source={{ uri: v.thumb }} style={StyleSheet.absoluteFill} contentFit="cover" transition={120} recyclingKey={v.id} />
        {v.duration ? (
          <View style={{ position: 'absolute', right: 8, bottom: 8, backgroundColor: 'rgba(0,0,0,.8)', borderRadius: 4, paddingHorizontal: 5, paddingVertical: 2 }}>
            <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>{v.duration}</Text>
          </View>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', gap: 12, paddingHorizontal: 12, paddingTop: 10 }}>
        {v.avatar ? <Image source={{ uri: v.avatar }} style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: '#272727' }} /> : <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: '#272727' }} />}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: '#fff', fontSize: 15, fontWeight: '600', lineHeight: 20 }} numberOfLines={2}>{v.title}</Text>
          <Text style={{ color: 'rgba(255,255,255,.6)', fontSize: 12, marginTop: 3 }} numberOfLines={1}>{[v.channel, v.meta].filter(Boolean).join(' · ')}</Text>
        </View>
        <Pressable onPress={onMore} hitSlop={10} accessibilityRole="button" accessibilityLabel={tr('More options')} style={{ paddingTop: 2 }}>
          <Icon name="ellipsis" size={16} color="#fff" />
        </Pressable>
      </View>
    </Pressable>
  );
}

function Bare({ icon, label, onPress, size = 20 }: { icon: string; label: string; onPress: () => void; size?: number }) {
  return (
    <Pressable onPress={onPress} hitSlop={10} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => ({ padding: 4, opacity: pressed ? 0.6 : 1 })}>
      <Icon name={icon} size={size} color="#fff" />
    </Pressable>
  );
}

function Pill({ label, onPress, dark }: { label: string; onPress: () => void; dark?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({ height: 36, paddingHorizontal: 16, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: dark ? 'rgba(255,255,255,.18)' : '#fff', opacity: pressed ? 0.75 : 1 })}>
      <Text style={{ color: dark ? '#fff' : '#0f0f0f', fontWeight: '700', fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
}

function Action({ icon, label, a11y, onPress }: { icon: string; label: string; a11y?: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={a11y ?? label} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: label ? 14 : 12, borderRadius: 18, backgroundColor: '#272727', opacity: pressed ? 0.7 : 1 })}>
      <Icon name={icon} size={17} color="#fff" />
      {label ? <Text style={{ color: '#fff', fontSize: 14, fontWeight: '600' }}>{label}</Text> : null}
    </Pressable>
  );
}

/** Seek line under the video: 3pt at rest, a thumb appears while the controls are up. */
function SeekLine({ position, buffered, duration, active, onSeek }: { position: number; buffered: number; duration: number; active: boolean; onSeek: (s: number) => void }) {
  const t = useTrack();
  const [drag, setDrag] = useState<number | null>(null);
  const frac = drag ?? (duration ? Math.min(1, position / duration) : 0);
  const buf = duration ? Math.min(1, buffered / duration) : 0;
  const show = active || drag != null;
  return (
    <View
      style={{ height: 18, marginTop: -9, marginBottom: -9, justifyContent: 'center', zIndex: 3 }}
      onLayout={(e) => t.measure(e.currentTarget)}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => { t.measure(e.currentTarget); setDrag(t.frac(e.nativeEvent.pageX)); }}
      onResponderMove={(e) => setDrag(t.frac(e.nativeEvent.pageX))}
      onResponderRelease={(e) => { const f = t.frac(e.nativeEvent.pageX); setDrag(null); if (duration) onSeek(f * duration); }}
      accessibilityRole="adjustable"
      accessibilityLabel={tr('Seek')}>
      <View style={{ height: 3, backgroundColor: 'rgba(255,255,255,.25)' }}>
        <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${buf * 100}%`, backgroundColor: 'rgba(255,255,255,.45)' }} />
        <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${frac * 100}%`, backgroundColor: '#ff0033' }} />
      </View>
      {show ? <View style={{ position: 'absolute', left: `${frac * 100}%`, marginLeft: -7, width: 14, height: 14, borderRadius: 7, backgroundColor: '#ff0033' }} /> : null}
    </View>
  );
}

const st = StyleSheet.create({
  big: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(0,0,0,.45)', alignItems: 'center', justifyContent: 'center' },
  time: { color: '#fff', fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  subscribe: { marginLeft: 'auto', height: 36, paddingHorizontal: 16, borderRadius: 18, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  card: { marginHorizontal: 12, marginTop: 16, padding: 14, borderRadius: 14, backgroundColor: '#212121' },
});
