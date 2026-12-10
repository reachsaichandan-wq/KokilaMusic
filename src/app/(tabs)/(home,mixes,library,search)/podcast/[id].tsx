import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Description, DetailScreen, Hero } from '@/components/detail';
import { openActions } from '@/components/media';
import { Text } from '@/components/text';
import { Button, ErrorView, Glass, IconButton, Loading } from '@/components/ui';
import { C } from '@/constants/theme';
import { isSaved } from '@/lib/db';
import { toggleSavedSynced } from '@/lib/sync';
import { useLoad } from '@/lib/hooks';
import { playQueue, usePlayer } from '@/lib/player';
import { podcast, type Episode, type Podcast } from '@/lib/yt/client';

import { tr } from '@/lib/i18n';
/** Podcast.dc.html: show header, follow, continue listening, episodes newest first. */
export default function PodcastScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: p, error, reload, set } = useLoad<Podcast>(() => podcast(id), [id]);
  const [following, setFollowing] = useState(isSaved(id));
  const [busy, setBusy] = useState(false);
  const playingId = usePlayer((s) => s.current?.id);

  const more = async () => {
    if (!p?.more || busy) return;
    setBusy(true);
    try {
      const r = await p.more();
      set({ ...p, episodes: [...p.episodes, ...r.episodes], more: r.more });
    } catch {
      set({ ...p, more: undefined });
    }
    setBusy(false);
  };
  const play = (i: number) => p && playQueue(p.episodes, i, p.title);
  const resume = p?.episodes.find((e) => e.progress && e.progress > 0 && e.progress < 0.97);

  return (
    <DetailScreen thumb={p?.thumb}>
      {error ? <ErrorView error={error} retry={reload} /> : !p ? <Loading /> : (
        <View>
          <Hero thumb={p.thumb} title={p.title} subtitle={p.author} meta={`${p.episodes.length}${p.more ? '+' : ''} episodes`} />
          <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 16, marginTop: 18 }}>
            <Button style={{ flex: 1 }} icon="play.fill" label={tr('Latest episode')} onPress={() => play(0)} />
            <Button
              style={{ flex: 1 }}
              kind="glass"
              icon={following ? 'checkmark' : 'plus'}
              label={following ? tr('Following') : tr('Follow')}
              onPress={() => setFollowing(toggleSavedSynced({ id, kind: 'podcast', title: p.title, subtitle: p.author, thumb: p.thumb ?? '' }))}
            />
          </View>
          <Description text={p.description} />

          {resume ? (
            <Pressable onPress={() => play(p.episodes.indexOf(resume))} style={{ marginHorizontal: 16, marginTop: 18 }} accessibilityRole="button">
              <Glass style={{ borderRadius: 22, padding: 16, gap: 6 }}>
                <Text style={{ color: C.roseSoft, fontSize: 11, fontWeight: '800', letterSpacing: 0.8 }}>{tr('CONTINUE')}</Text>
                <Text style={{ color: C.text, fontSize: 16, fontWeight: '700' }} numberOfLines={2}>{resume.title}</Text>
                <View style={{ height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,.15)', overflow: 'hidden' }}>
                  <View style={{ height: '100%', width: `${(resume.progress ?? 0) * 100}%`, backgroundColor: C.rose }} />
                </View>
              </Glass>
            </Pressable>
          ) : null}

          <Text style={{ color: C.text, fontSize: 22, fontWeight: '800', paddingHorizontal: 16, marginTop: 24, marginBottom: 6 }}>{tr('Episodes')}</Text>
          {p.episodes.map((e, i) => <EpisodeRow key={e.id + i} e={e} active={e.id === playingId} onPress={() => play(i)} />)}
          {p.more ? (
            <View style={{ padding: 16 }}>
              <Button kind="glass" label={busy ? tr('Loading…') : tr('More episodes')} onPress={more} disabled={busy} />
            </View>
          ) : null}
        </View>
      )}
    </DetailScreen>
  );
}

function EpisodeRow({ e, active, onPress }: { e: Episode; active: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} onLongPress={() => openActions(e)} style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 4, borderBottomWidth: 1, borderBottomColor: C.hairline }} accessibilityRole="button">
      {e.date ? <Text style={{ color: C.text3, fontSize: 12 }}>{e.date}</Text> : null}
      <Text style={{ color: active ? C.rose : C.text, fontSize: 16, fontWeight: '700' }} numberOfLines={2}>{e.title}</Text>
      {e.description ? <Text style={{ color: C.text2, fontSize: 13 }} numberOfLines={2}>{e.description}</Text> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 }}>
        <IconButton glass={false} name={active ? 'waveform' : 'play.fill'} size={16} color={C.text} label={tr('Play {title}', { title: e.title })} onPress={onPress} />
        {e.length ? <Text style={{ color: C.text2, fontSize: 13 }}>{e.length}</Text> : null}
        {e.progress ? (
          <View style={{ flex: 1, maxWidth: 80, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,.15)', overflow: 'hidden' }}>
            <View style={{ height: '100%', width: `${e.progress * 100}%`, backgroundColor: C.rose }} />
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}
