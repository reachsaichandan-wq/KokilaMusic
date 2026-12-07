import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';

import { Text } from '@/components/text';
import { C } from '@/constants/theme';
import { useSettings } from '@/lib/settings';

/** Google account photos come small (=s88); ask for one sharp enough for any size we draw. */
const sharp = (url: string) => url.replace(/=s\d+(-[^/?]*)?$/, '=s256-c-k-c0x00ffffff-no-rj');

/** The signed-in Google account's photo, or the first letter of the name on a gradient. */
export function Avatar({ size = 40, ring = true }: { size?: number; ring?: boolean }) {
  const name = useSettings((s) => s.signedInName);
  const photo = useSettings((s) => s.signedInPhoto);
  const box = { width: size, height: size, borderRadius: size / 2, borderWidth: ring ? 2 : 0, borderColor: 'rgba(255,255,255,.14)' };
  if (photo) {
    return <Image source={{ uri: sharp(photo) }} style={[box, { backgroundColor: C.card }]} contentFit="cover" transition={150} accessibilityIgnoresInvertColors />;
  }
  return (
    <LinearGradient colors={['#f48fb1', '#6a1b9a']} start={{ x: 0.8, y: 0 }} end={{ x: 0.2, y: 1 }} style={[box, { alignItems: 'center', justifyContent: 'center' }]}>
      <Text style={{ color: C.text, fontSize: size * 0.4, fontWeight: '700' }}>{(name || 'L').slice(0, 1).toUpperCase()}</Text>
    </LinearGradient>
  );
}
