import { Paths } from 'expo-file-system';
import { View } from 'react-native';

import { DetailScreen } from '@/components/detail';
import { openActions } from '@/components/media';
import { Cap, confirmDelete } from '@/components/settings-page';
import { Text } from '@/components/text';
import { Art, Button, Empty, Glass, Group, IconButton, SongRow, SwitchRow } from '@/components/ui';
import { C } from '@/constants/theme';
import { downloadedSongs } from '@/lib/db';
import { downloadsSize, fmtBytes, removeDownload, useDownloads } from '@/lib/downloads';
import { playQueue } from '@/lib/player';
import { useSettings } from '@/lib/settings';
import { artistNames } from '@/lib/types';

import { tr } from '@/lib/i18n';
const free = () => {
  try {
    return Paths.availableDiskSpace;
  } catch {
    return 0;
  }
};

/** Downloads.dc.html: storage bar, active downloads, songs on this phone. */
export default function Downloads() {
  useDownloads((s) => s.version); // refresh when a download finishes
  const active = useDownloads((s) => s.active);
  const wifiOnly = useSettings((s) => s.wifiOnlyDownloads);
  const set = useSettings((s) => s.set);
  const all = downloadedSongs();
  const done = all.filter((x) => x.downloadState === 'done');
  const used = downloadsSize();
  const total = used + free();
  const activeTracks = all.filter((x) => active[x.id] != null);

  return (
    <DetailScreen>
      <Text accessibilityRole="header" style={{ color: C.text, fontSize: 32, fontWeight: '800', paddingHorizontal: 16 }}>{tr('Downloads')}</Text>
      <View style={{ paddingHorizontal: 16, marginTop: 14 }}>
        <Glass style={{ borderRadius: 22, padding: 16, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ color: C.text, fontSize: 15, fontWeight: '700' }}>{tr('{n} used', { n: fmtBytes(used) })}</Text>
            <Text style={{ color: C.text2, fontSize: 14 }}>{tr('{n} free', { n: fmtBytes(free()) })}</Text>
          </View>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,.14)', overflow: 'hidden' }}>
            <View style={{ height: '100%', width: `${total ? Math.max(1, (used / total) * 100) : 0}%`, backgroundColor: C.rose }} />
          </View>
          <Text style={{ color: C.text2, fontSize: 12 }}>{tr('{length} songs', { length: done.length })}</Text>
        </Glass>
        <Group>
          <SwitchRow first title={tr('Download on Wi-Fi only')} sub={tr('Mobile data is not used for downloads')} value={wifiOnly} onChange={(v) => set('wifiOnlyDownloads', v)} />
        </Group>

        {activeTracks.length ? (
          <>
            <Cap>{tr('DOWNLOADING · {length}', { length: activeTracks.length })}</Cap>
            {activeTracks.map((t) => (
              <View key={t.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 }}>
                <Art uri={t.thumb} size={44} radius={8} />
                <View style={{ flex: 1, gap: 6 }}>
                  <Text numberOfLines={1} style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>{t.title}</Text>
                  <View style={{ height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,.14)', overflow: 'hidden' }}>
                    <View style={{ height: '100%', width: `${Math.round((active[t.id] ?? 0) * 100)}%`, backgroundColor: C.rose }} />
                  </View>
                </View>
              </View>
            ))}
          </>
        ) : null}

        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 26, marginBottom: 6 }}>
          <Text style={{ color: C.text2, fontSize: 12, fontWeight: '700', letterSpacing: 0.8, flex: 1 }}>{tr('ON THIS PHONE')}</Text>
          {done.length ? <Button kind="glass" label={tr('Play all')} icon="play.fill" onPress={() => playQueue(done, 0, 'Downloads')} /> : null}
        </View>
      </View>
      {done.length ? (
        done.map((t, i) => (
          <SongRow
            key={t.id}
            track={t}
            onPress={() => playQueue(done, i, 'Downloads')}
            onMore={() => openActions(t)}
            subtitle={`${artistNames(t.artists)}${t.fileSize ? ` · ${fmtBytes(t.fileSize)}` : ''}`}
            right={<IconButton glass={false} name="trash" size={16} color={C.text2} label={tr('Remove {title}', { title: t.title })} onPress={() => confirmDelete(tr('Remove download?'), tr('{title} will need internet to play.', { title: t.title }), () => removeDownload(t.id), tr('Remove'))} />}
          />
        ))
      ) : (
        <Empty icon="arrow.down.circle" title={tr('No downloads yet')} body={tr('Tap Save in the player, or the download button on an album or playlist.')} />
      )}
    </DetailScreen>
  );
}
