import { router } from 'expo-router';
import { View } from 'react-native';
import { Text } from '@/components/text';

import { Group, Row } from '@/components/ui';
import { C } from '@/constants/theme';
import { setSleepTimer, usePlayer } from '@/lib/player';

import { tr } from '@/lib/i18n';
const OPTIONS = [5, 10, 15, 30, 45, 60, 90];

export default function Sleep() {
  const at = usePlayer((s) => s.sleepAt);
  const pick = (m: number | null) => { setSleepTimer(m); router.back(); };
  return (
    <View style={{ flex: 1, backgroundColor: '#121118', padding: 16 }}>
      <Text style={{ color: C.text, fontSize: 22, fontWeight: '800', marginLeft: 4 }}>{tr('Sleep timer')}</Text>
      {at ? <Text style={{ color: C.roseSoft, marginLeft: 4, marginTop: 4 }}>{tr('Stops at {time}', { time: new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) })}</Text> : null}
      <Group>
        {OPTIONS.map((m, i) => <Row key={m} first={i === 0} title={tr('{m} minutes', { m: m })} onPress={() => pick(m)} />)}
        {at ? <Row danger title={tr('Turn off')} onPress={() => pick(null)} /> : null}
      </Group>
    </View>
  );
}
