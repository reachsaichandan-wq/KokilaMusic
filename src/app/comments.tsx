import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, FlatList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { Chip, ErrorView, IconButton, Loading } from '@/components/ui';
import { C } from '@/constants/theme';
import { useLoad } from '@/lib/hooks';
import { comments, type Comment } from '@/lib/yt/client';

import { tr } from '@/lib/i18n';
type More = (() => Promise<{ items: Comment[]; more?: unknown }>) | undefined;

/** Comments.dc.html: YouTube comments for the playing song, Top or Newest. */
export default function Comments() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <CommentsPanel id={id} onClose={() => router.back()} />;
}

/** The comments list itself; the video player on Android shows it inline under the video. */
export function CommentsPanel({ id, onClose, inline }: { id: string; onClose: () => void; inline?: boolean }) {
  const insets = useSafeAreaInsets();
  const [sort, setSort] = useState('Top');
  const { data, error, loading, reload } = useLoad(() => comments(id, sort === 'Top' ? 'TOP_COMMENTS' : 'NEWEST_FIRST'), [id, sort]);
  const [extra, setExtra] = useState<{ key: string; items: Comment[]; more: More }>({ key: '', items: [], more: undefined });
  const [busy, setBusy] = useState(false);
  const key = `${id}:${sort}`;
  const mine = extra.key === key ? extra : { key, items: [] as Comment[], more: data?.more as More };
  const list = [...(data?.items ?? []), ...mine.items];

  const loadMore = async () => {
    if (busy || !mine.more) return;
    setBusy(true);
    try {
      const r = await mine.more();
      setExtra({ key, items: [...mine.items, ...r.items], more: r.more as More });
    } catch {
      setExtra({ ...mine, more: undefined });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#121118', paddingTop: inline || insets.top > 30 ? 0 : insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: 16, paddingTop: 20, gap: 8 }}>
        <Text accessibilityRole="header" style={{ color: C.text, fontSize: 22, fontWeight: '800', flex: 1 }}>{tr('Comments')}</Text>
        <IconButton name="xmark" label={tr('Close')} onPress={onClose} />
      </View>
      {/* A plain row: a horizontal ScrollView here gets pulled up over the title inside an iOS form sheet. */}
      <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingBottom: 4 }}>
        {['Top', 'Newest'].map((x) => <Chip key={x} label={x} active={x === sort} onPress={() => setSort(x)} />)}
      </View>
      {loading && !list.length ? (
        <Loading />
      ) : error ? (
        <ErrorView error={error} retry={reload} />
      ) : (
        <FlatList
          data={list}
          keyExtractor={(c) => c.id}
          onEndReached={loadMore}
          onEndReachedThreshold={0.5}
          contentInsetAdjustmentBehavior="never"
          contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40, gap: 18 }}
          ListEmptyComponent={<Text style={{ color: C.text2, textAlign: 'center', marginTop: 40 }}>{tr('No comments on this song.')}</Text>}
          ListFooterComponent={busy ? <ActivityIndicator color={C.roseSoft} /> : undefined}
          renderItem={({ item: c }) => (
            <View style={{ flexDirection: 'row', gap: 12 }}>
              {c.avatar ? <Image source={{ uri: c.avatar }} style={{ width: 36, height: 36, borderRadius: 18 }} /> : <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: C.card }} />}
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ color: C.text2, fontSize: 13 }}>
                  <Text style={{ color: C.text, fontWeight: '700', fontSize: 13 }}>{c.author}</Text>
                  {c.time ? ` · ${c.time}` : ''}
                  {c.pinned ? tr(' · Pinned') : ''}
                </Text>
                <Text style={{ color: C.text, fontSize: 15, lineHeight: 21 }}>{c.text}</Text>
                <Text style={{ color: C.text3, fontSize: 12 }}>
                  {c.likes ? `♥ ${c.likes}` : ''}
                  {c.replies ? tr('   {replies} replies', { replies: c.replies }) : ''}
                </Text>
              </View>
            </View>
          )}
        />
      )}
    </View>
  );
}
