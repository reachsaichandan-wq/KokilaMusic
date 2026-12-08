import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Alert, Pressable, View } from 'react-native';

import { Cap, Note, SettingsPage, STYLE_NAMES } from '@/components/settings-page';
import { Text } from '@/components/text';
import { Glass, Group, SwitchRow } from '@/components/ui';
import { C } from '@/constants/theme';
import { usePlayer } from '@/lib/player';
import { useSettings, type PlayerStyle } from '@/lib/settings';

import { tr } from '@/lib/i18n';
const STYLES: { k: PlayerStyle; bg: [string, string]; art: number; radius: number; wave?: boolean }[] = [
  { k: 'ytm', bg: ['#3a1a1a', '#120a0a'], art: 54, radius: 8 },
  { k: 'spotify', bg: ['#1f3a2e', '#101214'], art: 50, radius: 6 },
  { k: 'aurora', bg: ['#7b2ff7', '#0b3d5c'], art: 50, radius: 12 },
  { k: 'glass', bg: ['#c2185b', '#2a0a3d'], art: 48, radius: 10 },
  { k: 'classic', bg: ['#14141a', '#14141a'], art: 52, radius: 4 },
  { k: 'expressive', bg: ['#2b1a3d', '#2b1a3d'], art: 40, radius: 20 },
  { k: 'waveform', bg: ['#0d1b2a', '#0d1b2a'], art: 36, radius: 4, wave: true },
];

/** Appearance.dc.html: Now playing style, theme and visual options. */
export default function Appearance() {
  const s = useSettings();
  const hasTrack = usePlayer((p) => !!p.current);

  const setTheme = (t: 'dark' | 'amoled') => {
    if (t === s.theme) return;
    s.set('theme', t);
    Alert.alert(tr('Theme saved'), tr('Restart the app to apply the new background everywhere.'));
  };

  return (
    <SettingsPage title={tr('Appearance')}>
      <Cap>{tr('NOW PLAYING STYLE')}</Cap>
      <View accessibilityRole="radiogroup" accessibilityLabel={tr('Player style')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {STYLES.map((x) => {
          const on = s.playerStyle === x.k;
          return (
            <Pressable key={x.k} onPress={() => s.set('playerStyle', x.k)} accessibilityRole="radio" accessibilityState={{ checked: on }} style={{ width: '31%', alignItems: 'center', gap: 6 }}>
              <LinearGradient colors={x.bg} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: '100%', height: 118, borderRadius: 16, padding: 10, alignItems: 'center', gap: 8, borderWidth: on ? 3 : 1, borderColor: on ? C.rose : 'rgba(255,255,255,.2)' }}>
                <View style={{ width: x.art, height: x.art, borderRadius: x.radius, backgroundColor: 'rgba(255,255,255,.75)' }} />
                {x.wave ? (
                  <View style={{ flexDirection: 'row', gap: 2, height: 12, alignItems: 'center' }}>
                    {Array.from({ length: 13 }, (_, i) => <View key={i} style={{ width: 2, height: 4 + ((i * 7) % 9), backgroundColor: i < 6 ? C.rose : 'rgba(255,255,255,.5)' }} />)}
                  </View>
                ) : (
                  <View style={{ width: 52, height: 4, borderRadius: 2, backgroundColor: '#fff' }} />
                )}
                <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                  <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#fff' }} />
                  <View style={{ width: x.k === 'expressive' ? 16 : 12, height: x.k === 'expressive' ? 16 : 12, borderRadius: 8, backgroundColor: '#fff' }} />
                  <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#fff' }} />
                </View>
              </LinearGradient>
              <Text style={{ color: on ? C.text : C.text2, fontSize: 13, fontWeight: '700' }}>{STYLE_NAMES[x.k]}</Text>
            </Pressable>
          );
        })}
      </View>
      {hasTrack ? (
        <Pressable onPress={() => router.push('/player')} accessibilityRole="button" style={{ marginTop: 14, alignSelf: 'flex-start' }}>
          <Glass style={{ borderRadius: 18, paddingHorizontal: 16, height: 36, justifyContent: 'center' }}>
            <Text style={{ color: C.text, fontSize: 13, fontWeight: '700' }}>{tr('Preview with current song')}</Text>
          </Glass>
        </Pressable>
      ) : (
        <Note>{tr('Play a song to preview the style.')}</Note>
      )}

      <Cap>{tr('THEME')}</Cap>
      <View accessibilityRole="radiogroup" accessibilityLabel={tr('Theme')} style={{ flexDirection: 'row', gap: 14 }}>
        {([['dark', 'Dark', '#14141a'], ['amoled', 'AMOLED', '#000000']] as const).map(([k, n, c]) => {
          const on = s.theme === k;
          return (
            <Pressable key={k} onPress={() => setTheme(k)} accessibilityRole="radio" accessibilityState={{ checked: on }} style={{ alignItems: 'center', gap: 6 }}>
              <View style={{ width: 52, height: 52, borderRadius: 16, backgroundColor: c, borderWidth: on ? 3 : 1, borderColor: on ? C.rose : 'rgba(255,255,255,.25)' }} />
              <Text style={{ color: on ? C.text : C.text2, fontSize: 12, fontWeight: '600' }}>{n}</Text>
            </Pressable>
          );
        })}
      </View>

      <Group>
        <SwitchRow first title={tr('Liquid Glass effect')} sub={tr('Blurred artwork behind the player and pages')} value={s.blurBackground} onChange={(v) => s.set('blurBackground', v)} />
      </Group>
      <Note>{tr('Light theme and alternate app icons need a future app build; they are not available yet.')}</Note>
    </SettingsPage>
  );
}
