import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, FlatList, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { Button, Empty, IconButton, Loading } from '@/components/ui';
import { C, Font } from '@/constants/theme';
import { cacheLyrics } from '@/lib/db';
import { useLoad } from '@/lib/hooks';
import { getLyrics } from '@/lib/lyrics';
import { seek, togglePlay, usePlayer } from '@/lib/player';

import { tr } from '@/lib/i18n';
const stamp = (s: number) => {
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${String(m).padStart(2, '0')}:${r.toFixed(2).padStart(5, '0')}`;
};

/** LyricsEditor.dc.html: tap along with the song to time each line, then save as synced lyrics on this phone. */
export default function LyricsEditor() {
  const insets = useSafeAreaInsets();
  const cur = usePlayer((s) => s.current);
  const pos = usePlayer((s) => s.position);
  const playing = usePlayer((s) => s.playing);
  const { data, loading } = useLoad(() => (cur ? getLyrics(cur) : Promise.resolve(null)), [cur?.id]);
  const lines = (data?.lines ?? []).map((l) => l.text).filter((t) => t.trim());
  const [times, setTimes] = useState<{ id: string; t: number[] }>({ id: '', t: [] });
  const t = times.id === cur?.id ? times.t : [];
  const done = t.length;

  const tap = () => {
    if (!cur || done >= lines.length) return;
    setTimes({ id: cur.id, t: [...t, pos] });
  };
  const back = () => {
    seek(Math.max(0, pos - 3));
    if (cur && done) setTimes({ id: cur.id, t: t.slice(0, -1) });
  };
  const save = () => {
    if (!cur || !done) return;
    const body = t.map((s, i) => `[${stamp(s)}]${lines[i]}`).join('\n');
    cacheLyrics(cur.id, 'mine', true, body);
    Alert.alert(tr('Saved'), tr('{done} timed lines saved on this phone for {title}.', { done: done, title: cur.title }), [{ text: 'OK', onPress: () => router.back() }]);
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.ink, paddingTop: insets.top + 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 }}>
        <IconButton name="xmark" label={tr('Close')} onPress={() => router.back()} />
        <Text accessibilityRole="header" style={{ color: C.text, fontSize: 20, fontWeight: '800', flex: 1 }}>{tr('Sync lyrics')}</Text>
        <Button kind="rose" label={tr('Save')} onPress={save} disabled={!done} />
      </View>
      {!cur ? (
        <Empty title={tr('Nothing playing')} body={tr('Play a song, then open Sync lyrics from the lyrics screen.')} />
      ) : loading ? (
        <Loading />
      ) : !lines.length ? (
        <Empty icon="quote.bubble" title={tr('No lyrics text to sync')} body={tr('This needs plain lyrics first; none were found for this song.')} />
      ) : (
        <>
          <Text style={{ color: C.text2, fontSize: 13, paddingHorizontal: 20, marginTop: 10 }}>{tr('Play the song and tap the big button as each line starts.')}</Text>
          <FlatList
            data={lines}
            keyExtractor={(_, i) => String(i)}
            contentContainerStyle={{ padding: 20, paddingBottom: 200 }}
            renderItem={({ item, index }) => (
              <View style={{ flexDirection: 'row', gap: 12, paddingVertical: 8, alignItems: 'baseline' }}>
                <Text style={{ width: 66, color: index < done ? C.mint : C.text3, fontFamily: Font.mono, fontSize: 13 }}>{index < done ? stamp(t[index]) : '--:--'}</Text>
                <Text style={{ flex: 1, color: index === done ? C.text : index < done ? C.text2 : 'rgba(255,255,255,.45)', fontSize: index === done ? 20 : 16, fontWeight: index === done ? '800' : '600' }}>{item}</Text>
              </View>
            )}
          />
          <View style={{ position: 'absolute', left: 16, right: 16, bottom: insets.bottom + 18, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Button kind="glass" label="−3s" onPress={back} />
            <Pressable onPress={tap} disabled={done >= lines.length} accessibilityRole="button" style={{ flex: 1, height: 60, borderRadius: 30, backgroundColor: done >= lines.length ? C.card : C.rose, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#fff', fontSize: 17, fontWeight: '800' }}>{done >= lines.length ? tr('All lines timed') : tr('Tap line {n} of {length}', { n: done + 1, length: lines.length })}</Text>
            </Pressable>
            <IconButton name={playing ? 'pause.fill' : 'play.fill'} label={playing ? tr('Pause') : tr('Play')} onPress={togglePlay} />
          </View>
        </>
      )}
    </View>
  );
}
