import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Text } from '@/components/text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Empty, IconButton, Loading } from '@/components/ui';
import { C } from '@/constants/theme';
import { activeLine, getLyrics, type Lyrics } from '@/lib/lyrics';
import { seek, togglePlay, usePlayer } from '@/lib/player';
import { useLoad } from '@/lib/hooks';
import { useSettings } from '@/lib/settings';
import { artistNames } from '@/lib/types';

import { tr } from '@/lib/i18n';
export default function LyricsScreen() {
  const insets = useSafeAreaInsets();
  const cur = usePlayer((s) => s.current);
  const pos = usePlayer((s) => s.position);
  const playing = usePlayer((s) => s.playing);
  const offset = useSettings((s) => s.lyricsOffsetMs);
  const setS = useSettings((s) => s.set);
  const [forced, setForced] = useState(0);
  const res = useLoad<Lyrics | null>(() => (cur ? getLyrics(cur, forced > 0) : Promise.resolve(null)), [cur?.id, forced]);
  const lyrics: Lyrics | null | undefined = res.loading ? undefined : (res.data ?? null);
  const scroller = useRef<any>(null);
  const ys = useRef<number[]>([]);


  const active = lyrics?.synced ? activeLine(lyrics.lines, pos, offset) : -1;
  useEffect(() => {
    if (active >= 0 && ys.current[active] != null) scroller.current?.scrollTo({ y: Math.max(0, ys.current[active] - 220), animated: true });
  }, [active]);

  return (
    <View style={{ flex: 1, backgroundColor: C.ink }}>
      {cur ? <Image source={{ uri: cur.thumb }} blurRadius={70} style={{ position: 'absolute', inset: 0, opacity: 0.6 } as any} /> : null}
      <LinearGradient colors={['rgba(6,6,10,.4)', 'rgba(6,6,10,.85)']} style={{ position: 'absolute', inset: 0 } as any} />
      <View style={{ paddingTop: insets.top + 6, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <IconButton name="chevron.down" label={tr('Close lyrics')} onPress={() => router.back()} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: C.text, fontWeight: '800', fontSize: 16 }} numberOfLines={1}>{cur?.title}</Text>
          <Text style={{ color: C.text2, fontSize: 13 }} numberOfLines={1}>{cur ? artistNames(cur.artists) : ''}{lyrics ? ` · ${lyrics.source}${lyrics.synced ? ' · synced' : ''}` : ''}</Text>
        </View>
        {lyrics ? <IconButton name="square.and.arrow.up" label={tr('Share lyrics')} onPress={() => router.push('/share-lyrics')} /> : null}
        {lyrics ? <IconButton name="clock" label={tr('Sync lyrics')} onPress={() => router.push('/lyrics-editor')} /> : null}
        <IconButton name={playing ? 'pause.fill' : 'play.fill'} label={playing ? tr('Pause') : tr('Play')} onPress={togglePlay} />
      </View>

      <ScrollView ref={scroller} contentContainerStyle={{ padding: 24, paddingBottom: 260 }}>
        {lyrics === undefined ? <Loading label={tr('Finding lyrics')} /> : null}
        {lyrics === null ? <Empty icon="quote.bubble" title={tr('No lyrics found')} body={tr('Sources are tried in the order set in Settings › Lyrics.')} action={<Button kind="glass" label={tr('Search again')} onPress={() => setForced((n) => n + 1)} />} /> : null}
        {lyrics?.lines.map((l, i) => {
          const on = i === active;
          const past = lyrics.synced && i < active;
          return (
            <Pressable key={i} onLayout={(e) => { ys.current[i] = e.nativeEvent.layout.y; }} onPress={() => lyrics.synced && l.time >= 0 && seek(l.time - offset / 1000)} accessibilityRole={lyrics.synced ? 'button' : undefined}>
              <Text style={{ color: on ? C.text : past ? 'rgba(255,255,255,.4)' : lyrics.synced ? 'rgba(255,255,255,.55)' : C.text, fontSize: lyrics.synced ? 28 : 20, fontWeight: '800', lineHeight: lyrics.synced ? 36 : 30, marginVertical: lyrics.synced ? 10 : 2 }}>
                {l.text || '♪'}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {lyrics ? (
        <View style={{ position: 'absolute', left: 16, right: 16, bottom: insets.bottom + 16, flexDirection: 'row', gap: 8, justifyContent: 'center' }}>
          {lyrics.synced ? (
            <>
              <Button kind="glass" label="−0.5s" onPress={() => setS('lyricsOffsetMs', offset - 500)} />
              <Button kind="glass" label={`${offset >= 0 ? '+' : ''}${(offset / 1000).toFixed(1)}s`} onPress={() => setS('lyricsOffsetMs', 0)} />
              <Button kind="glass" label="+0.5s" onPress={() => setS('lyricsOffsetMs', offset + 500)} />
            </>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
