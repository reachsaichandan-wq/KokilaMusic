import { Redirect } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { Platform } from 'react-native';

import { GlassTabs } from '@/components/glass-tabbar';

import { MiniPlayer } from '@/components/media';
import { VideoAccessory } from '@/components/video-accessory';
import { C } from '@/constants/theme';
import { usePlayer } from '@/lib/player';
import { useSettings } from '@/lib/settings';
import { useVideo } from '@/lib/video';

function Accessory() {
  const placement = NativeTabs.BottomAccessory.usePlacement();
  // An open video takes the mini player's place.
  const video = useVideo((s) => !!s.id);
  return video ? <VideoAccessory compact={placement === 'inline'} /> : <MiniPlayer compact={placement === 'inline'} />;
}

export default function TabsLayout() {
  const onboarded = useSettings((s) => s.onboarded);
  if (!onboarded) return <Redirect href="/welcome" />;
  return Platform.OS === 'ios' ? <IosTabs /> : <GlassTabs />;
}

/** iOS: system tab bar, which is real Liquid Glass on iOS 26+. */
function IosTabs() {
  const hasTrack = usePlayer((s) => !!s.current);
  const hasVideo = useVideo((s) => !!s.id);
  return (
    <NativeTabs tintColor={C.rose} minimizeBehavior="onScrollDown">
      {hasTrack || hasVideo ? (
        <NativeTabs.BottomAccessory>
          <Accessory />
        </NativeTabs.BottomAccessory>
      ) : null}
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'house', selected: 'house.fill' }} md="home" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="mixes">
        <NativeTabs.Trigger.Label>Mixes</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'music.note', selected: 'music.note' }} md="queue_music" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="library">
        <NativeTabs.Trigger.Label>Library</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'books.vertical', selected: 'books.vertical.fill' }} md="library_music" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="search" role="search">
        <NativeTabs.Trigger.Label>Search</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="magnifyingglass" md="search" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
