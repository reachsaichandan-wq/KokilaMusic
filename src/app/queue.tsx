import { router } from 'expo-router';
import { FlatList, Pressable, View } from 'react-native';
import { Text } from '@/components/text';

import { openActions, TrackActionsHost } from '@/components/media';
import { Art, Icon, IconButton } from '@/components/ui';
import { C } from '@/constants/theme';
import { clearUpcoming, moveInQueue, removeFromQueue, skipTo, toggleShuffle, upcoming, usePlayer } from '@/lib/player';
import { artistNames } from '@/lib/types';

import { tr } from '@/lib/i18n';
export default function Queue() {
  const cursor = usePlayer((s) => s.cursor);
  const title = usePlayer((s) => s.queueTitle);
  const shuffle = usePlayer((s) => s.shuffle);
  usePlayer((s) => s.order); // re-render on reorder
  const list = upcoming();

  return (
    <View style={{ flex: 1, backgroundColor: '#121118' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: 16, paddingTop: 22, gap: 8, backgroundColor: '#121118', zIndex: 2 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: C.text, fontSize: 22, fontWeight: '800' }}>{tr('Up next')}</Text>
          <Text style={{ color: C.text2, fontSize: 13 }} numberOfLines={1}>{tr('{title} · {count} songs', { title: title || tr('Queue'), count: Math.max(0, list.length - cursor - 1) })}</Text>
        </View>
        <IconButton name="shuffle" color={shuffle ? C.rose : C.text} label={tr('Shuffle')} onPress={toggleShuffle} />
        <IconButton name="trash" label={tr('Clear upcoming')} onPress={clearUpcoming} />
        <IconButton name="xmark" label={tr('Close')} onPress={() => router.back()} />
      </View>
      {/* iOS sheets: the list must be clipped to its own box, or rows draw over the header while the sheet settles. */}
      <View style={{ flex: 1, overflow: 'hidden' }}>
      <FlatList
        style={{ flex: 1 }}
        contentInsetAdjustmentBehavior="never"
        automaticallyAdjustContentInsets={false}
        data={list}
        keyExtractor={(x) => x.track.id + x.pos}
        initialScrollIndex={Math.max(0, Math.min(cursor, list.length - 1))}
        getItemLayout={(_, i) => ({ length: 64, offset: 64 * i, index: i })}
        contentContainerStyle={{ paddingBottom: 40 }}
        renderItem={({ item: { track, pos } }) => {
          const now = pos === cursor;
          const past = pos < cursor;
          return (
            <Pressable onPress={() => skipTo(pos)} onLongPress={() => openActions(track)} style={{ height: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, opacity: past ? 0.45 : 1, backgroundColor: now ? 'rgba(255,92,122,.12)' : undefined }} accessibilityLabel={`${track.title}${now ? ', now playing' : ''}`}>
              <Art uri={track.thumb} size={46} radius={8} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ color: now ? C.rose : C.text, fontSize: 15, fontWeight: '600' }}>{track.title}</Text>
                <Text numberOfLines={1} style={{ color: C.text2, fontSize: 13 }}>{artistNames(track.artists)}</Text>
              </View>
              {now ? <Icon name="waveform" size={18} color={C.rose} /> : null}
              {!now && !past ? (
                <>
                  <Pressable onPress={() => moveInQueue(pos, Math.max(cursor + 1, pos - 1))} hitSlop={6} accessibilityLabel={tr('Move up')}><Icon name="chevron.up" size={16} color={C.text2} /></Pressable>
                  <Pressable onPress={() => moveInQueue(pos, Math.min(list.length - 1, pos + 1))} hitSlop={6} accessibilityLabel={tr('Move down')}><Icon name="chevron.down" size={16} color={C.text2} /></Pressable>
                  <Pressable onPress={() => removeFromQueue(pos)} hitSlop={6} accessibilityLabel={tr('Remove')}><Icon name="minus.circle" size={18} color={C.text2} /></Pressable>
                </>
              ) : null}
            </Pressable>
          );
        }}
      />
      </View>
      <TrackActionsHost />
    </View>
  );
}
