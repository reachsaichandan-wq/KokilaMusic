import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Share, View } from 'react-native';
import { Text, TextInput } from '@/components/text';

import { DetailScreen } from '@/components/detail';
import { Art, Button, FieldRow, Group, IconButton, Row } from '@/components/ui';
import { C } from '@/constants/theme';
import { addToQueue, usePlayer } from '@/lib/player';
import { useSettings } from '@/lib/settings';
import { approve, approveSuggestion, createRoom, disconnect, joinRoom, kick, reject, rejectSuggestion, roomLink, transferHost, useTogether } from '@/lib/together';
import { artistNames } from '@/lib/types';

export default function Together() {
  const params = useLocalSearchParams<{ code?: string }>();
  const t = useTogether();
  const s = useSettings();
  const cur = usePlayer((x) => x.current);
  const [typed, setCode] = useState<string | null>(null);
  const code = typed ?? params.code ?? '';
  // From the subscribed state, not isHost(): React Compiler caches a no-argument call made during
  // render, so the screen would keep the answer from before the room existed.
  const host = !!t.userId && t.userId === t.hostId;

  if (!s.togetherEnabled) {
    return (
      <DetailScreen>
        <Title />
        <Text style={{ color: C.text2, paddingHorizontal: 16, lineHeight: 21 }}>
          Listen Together plays the same song in sync with friends. It connects to a community relay server ({s.togetherServer || 'metroserverx.meowery.eu'}), which sees your display name, room code and the songs you play while you are in a room. Nothing is sent until you turn it on.
        </Text>
        <View style={{ padding: 16 }}><Button label="Turn on Listen Together" icon="person.2.fill" onPress={() => s.set('togetherEnabled', true)} /></View>
      </DetailScreen>
    );
  }

  if (t.status !== 'in_room') {
    return (
      <DetailScreen>
        <Title />
        <Group title="You">
          <FieldRow first title="Display name" value={s.togetherName} onChange={(v) => s.set('togetherName', v)} placeholder="Listener" />
        </Group>
        <View style={{ padding: 16, gap: 10 }}>
          <Button label={t.status === 'connecting' ? 'Connecting…' : 'Start a room'} icon="plus" onPress={createRoom} disabled={t.status === 'connecting'} />
        </View>
        <Group title="Join a room">
          <View style={{ flexDirection: 'row', alignItems: 'center', padding: 12, gap: 10 }}>
            <TextInput value={code} onChangeText={setCode} placeholder="Room code" placeholderTextColor={C.text3} autoCapitalize="characters" autoCorrect={false} style={{ flex: 1, color: C.text, fontSize: 20, fontWeight: '700', letterSpacing: 2 }} accessibilityLabel="Room code" />
            <Button label={t.status === 'waiting' ? 'Waiting…' : 'Join'} onPress={() => joinRoom(code)} disabled={!code.trim() || t.status === 'waiting'} />
          </View>
        </Group>
        {t.status === 'waiting' ? <Text style={{ color: C.text2, textAlign: 'center', marginTop: 12 }}>Waiting for the host to let you in…</Text> : null}
        {t.error ? <Text style={{ color: C.danger, textAlign: 'center', marginTop: 12, paddingHorizontal: 16 }}>{t.error}</Text> : null}
      </DetailScreen>
    );
  }

  return (
    <DetailScreen right={<IconButton name="rectangle.portrait.and.arrow.right" label="Leave room" onPress={() => disconnect()} />}>
      <Title />
      <View style={{ alignItems: 'center', gap: 6 }}>
        <Text style={{ color: C.text2, fontSize: 13, fontWeight: '700', letterSpacing: 1 }}>ROOM CODE</Text>
        <Text style={{ color: C.text, fontSize: 44, fontWeight: '900', letterSpacing: 6 }} selectable>{t.roomCode}</Text>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button kind="glass" icon="doc.on.doc" label="Copy" onPress={() => Clipboard.setStringAsync(t.roomCode ?? '')} />
          <Button kind="glass" icon="square.and.arrow.up" label="Invite" onPress={() => Share.share({ message: `Listen with me: ${roomLink(t.roomCode ?? '')} (code ${t.roomCode})` })} />
        </View>
        <Text style={{ color: C.text3, fontSize: 12 }}>{host ? 'You are the host. Your playback is shared.' : 'The host controls playback.'}</Text>
        {t.reconnecting ? <Text style={{ color: C.roseSoft, fontSize: 13, fontWeight: '600' }}>Connection lost. Reconnecting…</Text> : null}
        {t.error && !t.reconnecting ? <Text style={{ color: C.danger, fontSize: 13 }}>{t.error}</Text> : null}
      </View>

      {cur ? (
        <Group title="Now playing">
          <Row first title={cur.title} sub={artistNames(cur.artists)} right={<Art uri={cur.thumb} size={40} radius={6} />} />
        </Group>
      ) : null}

      {host && t.requests.length ? (
        <Group title="Wants to join">
          {t.requests.map((r, i) => (
            <Row key={r.userId} first={i === 0} title={r.username} right={<View style={{ flexDirection: 'row', gap: 6 }}><Button kind="glass" label="Decline" onPress={() => reject(r.userId)} /><Button label="Let in" onPress={() => approve(r.userId)} /></View>} />
          ))}
        </Group>
      ) : null}

      {host && t.suggestions.length ? (
        <Group title="Suggestions">
          {t.suggestions.map((x, i) => (
            <Row
              key={x.id}
              first={i === 0}
              title={x.track.title}
              sub={`from ${x.from}`}
              right={<View style={{ flexDirection: 'row', gap: 6 }}><IconButton name="xmark" label="Reject" onPress={() => rejectSuggestion(x.id)} /><IconButton name="checkmark" label="Add next" onPress={() => { approveSuggestion(x.id); addToQueue([x.track], true); }} /></View>}
            />
          ))}
        </Group>
      ) : null}

      <Group title={`Listeners · ${t.members.length}`}>
        {t.members.map((m, i) => (
          <Row
            key={m.userId}
            first={i === 0}
            title={`${m.username}${m.userId === t.userId ? ' (you)' : ''}`}
            sub={m.userId === t.hostId ? 'Host' : undefined}
            right={host && m.userId !== t.userId ? (
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <IconButton name="crown" label={`Make ${m.username} host`} onPress={() => transferHost(m.userId)} />
                <IconButton name="person.fill.xmark" label={`Remove ${m.username}`} onPress={() => kick(m.userId)} />
              </View>
            ) : undefined}
          />
        ))}
      </Group>

      {t.log.length ? (
        <Group title="Activity">
          {t.log.slice(0, 8).map((l, i) => <Row key={i} first={i === 0} title={l} />)}
        </Group>
      ) : null}
    </DetailScreen>
  );
}

const Title = () => <Text style={{ color: C.text, fontSize: 32, fontWeight: '800', paddingHorizontal: 16, marginBottom: 14 }}>Listen Together</Text>;
