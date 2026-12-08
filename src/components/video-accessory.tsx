import { Image } from 'expo-image';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { Text } from '@/components/text';
import { Icon } from '@/components/ui';
import { C } from '@/constants/theme';
import { closeVideo, useVideo, videoControl } from '@/lib/video';

import { tr } from '@/lib/i18n';
/** The collapsed video in the iOS tab bar's bottom accessory (replaces the music mini player). */
export function VideoAccessory({ compact }: { compact?: boolean }) {
  const v = useVideo();
  if (!v.id) return null;
  const thumb = v.thumb || `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`;
  return (
    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', paddingLeft: compact ? 6 : 8, paddingRight: 4, gap: 10 }}>
      <Pressable onPress={videoControl.expand} style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 }} accessibilityRole="button" accessibilityLabel={tr('Expand video {n}', { n: v.title ?? '' })}>
        <Image source={{ uri: thumb }} style={{ width: compact ? 44 : 60, height: compact ? 25 : 34, borderRadius: 6, backgroundColor: '#272727' }} contentFit="cover" />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: C.text, fontSize: 14, fontWeight: '700' }} numberOfLines={1}>{v.title}</Text>
          {compact ? null : <Text style={{ color: C.text2, fontSize: 12 }} numberOfLines={1}>{v.author}</Text>}
        </View>
      </Pressable>
      <Pressable onPress={() => videoControl.toggle()} hitSlop={8} accessibilityRole="button" accessibilityLabel={v.playing ? tr('Pause video') : tr('Play video')} style={{ padding: 6 }}>
        {v.loading ? <ActivityIndicator color={C.text} /> : <Icon name={v.playing ? 'pause.fill' : 'play.fill'} size={22} color={C.text} />}
      </Pressable>
      <Pressable onPress={closeVideo} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr('Close video')} style={{ padding: 6 }}>
        <Icon name="xmark" size={18} color={C.text} />
      </Pressable>
    </View>
  );
}

