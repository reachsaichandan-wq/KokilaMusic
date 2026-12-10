import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Text, TextInput } from '@/components/text';

import { Button } from '@/components/ui';
import { C } from '@/constants/theme';
import { getSong } from '@/lib/db';
import { createPlaylistSynced } from '@/lib/sync';

import { tr } from '@/lib/i18n';
import { openPage } from '@/lib/tab-chrome';
/** Sheet: name a new local playlist. `songId` adds that song to it. */
export default function NewPlaylist() {
  const { songId } = useLocalSearchParams<{ songId?: string }>();
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');

  const save = () => {
    const song = songId ? getSong(songId) : null;
    const id = createPlaylistSynced(name.trim(), desc.trim() || undefined, song ? [song] : []);
    // openPage closes this sheet itself before opening the new playlist in the current tab.
    if (song) router.back();
    else openPage({ pathname: '/playlist/[id]', params: { id } });
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#121118', padding: 20, gap: 14 }}>
      <Text style={{ color: C.text, fontSize: 22, fontWeight: '800' }}>{tr('New playlist')}</Text>
      <TextInput autoFocus value={name} onChangeText={setName} placeholder={tr('Name')} placeholderTextColor={C.text3} style={input} accessibilityLabel={tr('Playlist name')} returnKeyType="next" />
      <TextInput value={desc} onChangeText={setDesc} placeholder={tr('Description (optional)')} placeholderTextColor={C.text3} style={input} accessibilityLabel={tr('Description')} />
      <Text style={{ color: C.text3, fontSize: 12 }}>{tr('Saved on this phone only.')}</Text>
      <Button label={tr('Create')} onPress={save} disabled={!name.trim()} />
    </View>
  );
}

const input = { color: C.text, fontSize: 17, backgroundColor: 'rgba(255,255,255,.07)', borderRadius: 14, paddingHorizontal: 14, height: 50 } as const;
