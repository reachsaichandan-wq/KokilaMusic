import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, View } from 'react-native';
import { Progressive } from '@/components/progressive';
import { Text } from '@/components/text';

import { DetailScreen, Hero } from '@/components/detail';
import { openActions, PlayAllBar } from '@/components/media';
import { Button, Empty, SongRow } from '@/components/ui';
import { C } from '@/constants/theme';
import { downloadedSongs, likedSongs, mostPlayed } from '@/lib/db';
import { downloadAll, downloadsSize, fmtBytes, removeDownload, useDownloads } from '@/lib/downloads';
import { useNow } from '@/lib/hooks';
import { playQueue } from '@/lib/player';
import type { Track } from '@/lib/types';

import { tr } from '@/lib/i18n';
const META = {
  liked: { title: tr('Liked songs'), sub: tr('Kept on this phone'), icon: 'heart.fill' },
  downloads: { title: tr('Downloads'), sub: tr('Plays offline'), icon: 'arrow.down.circle.fill' },
  top: { title: tr('Most played'), sub: tr('Last 30 days'), icon: 'flame.fill' },
} as const;

export default function Collection() {
  const { kind } = useLocalSearchParams<{ kind: keyof typeof META }>();
  const meta = META[kind] ?? META.liked;
  const [tick, setTick] = useState(0);
  const active = useDownloads((s) => s.active);
  useDownloads((s) => s.version);
  useFocusEffect(useCallback(() => setTick((t) => t + 1), []));
  void tick;
  const now = useNow(3_600_000);

  const list: (Track & { plays?: number })[] =
    kind === 'downloads' ? downloadedSongs() : kind === 'top' ? mostPlayed(now - 30 * 86_400_000, 100) : likedSongs();
  const pending = Object.keys(active).length;

  return (
    <DetailScreen thumb={list[0]?.thumb}>
      <Hero thumb={list[0]?.thumb} title={meta.title} subtitle={meta.sub} meta={`${list.length} songs${kind === 'downloads' ? ` · ${fmtBytes(downloadsSize())}` : ''}`} />
      <PlayAllBar tracks={list} title={meta.title} onDownload={kind !== 'downloads' ? () => downloadAll(list) : undefined} />
      {pending ? <Text style={{ color: C.roseSoft, textAlign: 'center', marginTop: 12 }}>{tr('Downloading {pending}…', { pending: pending })}</Text> : null}
      {!list.length ? <Empty icon={meta.icon} title={tr('No {toLowerCase} yet', { toLowerCase: meta.title.toLowerCase() })} /> : null}
      <View style={{ marginTop: 12 }}>
        <Progressive items={list} render={(t, i) => (
          <SongRow
            key={t.id}
            track={t}
            index={kind === 'top' ? i + 1 : undefined}
            subtitle={kind === 'top' && t.plays ? tr('{plays} plays', { plays: t.plays }) : undefined}
            onPress={() => playQueue(list, i, meta.title)}
            onMore={() => openActions(t)}
          />
        )} />
      </View>
      {kind === 'downloads' && list.length ? (
        <View style={{ padding: 16 }}>
          <Button
            kind="danger"
            icon="trash"
            label={tr('Remove all downloads')}
            onPress={() =>
              Alert.alert(tr('Remove all downloads?'), tr('The files are deleted from this phone. You can download them again later.'), [
                { text: tr('Cancel'), style: 'cancel' },
                { text: tr('Remove'), style: 'destructive', onPress: () => { list.forEach((t) => removeDownload(t.id)); setTick((x) => x + 1); } },
              ])
            }
          />
        </View>
      ) : null}
    </DetailScreen>
  );
}
