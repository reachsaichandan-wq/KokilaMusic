import { router } from 'expo-router';
import { View } from 'react-native';
import { Text } from '@/components/text';

import { Group, Row } from '@/components/ui';
import { C } from '@/constants/theme';
import { setSleepTimer, usePlayer } from '@/lib/player';

const OPTIONS = [5, 10, 15, 30, 45, 60, 90];

export default function Sleep() {
  const at = usePlayer((s) => s.sleepAt);
  const pick = (m: number | null) => { setSleepTimer(m); router.back(); };
  return (
    <View style={{ flex: 1, backgroundColor: '#121118', padding: 16 }}>
      <Text style={{ color: C.text, fontSize: 22, fontWeight: '800', marginLeft: 4 }}>Sleep timer</Text>
      {at ? <Text style={{ color: C.roseSoft, marginLeft: 4, marginTop: 4 }}>Stops at {new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</Text> : null}
      <Group>
        {OPTIONS.map((m, i) => <Row key={m} first={i === 0} title={`${m} minutes`} onPress={() => pick(m)} />)}
        {at ? <Row danger title="Turn off" onPress={() => pick(null)} /> : null}
      </Group>
    </View>
  );
}
