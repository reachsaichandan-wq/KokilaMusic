import { router } from 'expo-router';
import { View } from 'react-native';

import { Group, Row } from '@/components/ui';

import { tr } from '@/lib/i18n';
export default function Create() {
  const go = (path: '/new-playlist' | '/together' | '/wrapped') => { router.back(); router.push(path); };
  return (
    <View style={{ flex: 1, backgroundColor: '#121118', padding: 16 }}>
      <Group title={tr('Create')}>
        <Row first icon="music.note.list" title={tr('New playlist')} sub={tr('Kept on this phone')} onPress={() => go('/new-playlist')} />
        <Row icon="person.2.fill" title={tr('Listen Together')} sub={tr('Start or join a room')} onPress={() => go('/together')} />
        <Row icon="chart.bar.xaxis" title={tr('Your stats')} sub={tr('Wrapped, from local history')} onPress={() => go('/wrapped')} />
      </Group>
    </View>
  );
}
