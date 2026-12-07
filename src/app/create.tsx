import { router } from 'expo-router';
import { View } from 'react-native';

import { Group, Row } from '@/components/ui';

export default function Create() {
  const go = (path: '/new-playlist' | '/together' | '/wrapped') => { router.back(); router.push(path); };
  return (
    <View style={{ flex: 1, backgroundColor: '#121118', padding: 16 }}>
      <Group title="Create">
        <Row first icon="music.note.list" title="New playlist" sub="Kept on this phone" onPress={() => go('/new-playlist')} />
        <Row icon="person.2.fill" title="Listen Together" sub="Start or join a room" onPress={() => go('/together')} />
        <Row icon="chart.bar.xaxis" title="Your stats" sub="Wrapped, from local history" onPress={() => go('/wrapped')} />
      </Group>
    </View>
  );
}
