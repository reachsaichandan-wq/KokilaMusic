import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

import { Text } from '@/components/text';
import { Glass, Icon } from '@/components/ui';
import { C } from '@/constants/theme';
import { apkToOffer, downloadApk, snoozeApk, type LatestApk } from '@/lib/apk-update';
import { applyAppUpdate, dismissAppUpdate, startUpdateChecks, useAppUpdate, type Change } from '@/lib/app-updates';

import { currentLanguage, tr } from '@/lib/i18n';

/**
 * "What's new" card in the middle of the screen, shown once an update has downloaded. It lists the
 * update's changelog (`extra.changelog` in app.json, read from the downloaded update). Publish with
 * `node scripts/ota.js`, which won't send an update whose changelog hasn't been rewritten.
 */
export function UpdateBanner() {
  const { phase, message, changes, dismissed } = useAppUpdate();
  const { width, height } = useWindowDimensions();
  const show = phase === 'ready' && !dismissed;
  const [anim] = useState(() => new Animated.Value(0));
  // A newer APK to install (native changes an OTA can't bring), offered once the app has settled.
  const [apk, setApk] = useState<LatestApk | null>(null);

  useEffect(() => {
    startUpdateChecks();
    const t = setTimeout(() => setApk(apkToOffer()), 6000);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (show) Animated.spring(anim, { toValue: 1, useNativeDriver: true, damping: 16, stiffness: 180, mass: 0.8 }).start();
    else anim.setValue(0);
  }, [show, anim]);

  if (!show) return apk ? <ApkCard apk={apk} onClose={() => setApk(null)} /> : null;
  // The update's changelog (`extra.changelog`, written by scripts/ota.js for every push) first, in the
  // app's language when the item has it; the `eas update --message` note is the fallback.
  const lang = currentLanguage();
  const fromChangelog = changes?.map((c) => ({ icon: c.icon, text: c.t?.[lang] || tr(c.text) }));
  const fromMessage = message
    ?.split(/\n+|\.\s+(?=[A-Z])/)
    .map((t) => t.trim().replace(/\.$/, ''))
    .filter(Boolean)
    .slice(0, 8)
    .map((text) => ({ icon: 'sparkles', text }));
  const list = fromChangelog?.length ? fromChangelog : fromMessage?.length ? fromMessage : [{ icon: 'sparkles', text: tr('Fixes and improvements') }];
  const cardW = Math.min(width - 40, 380);
  const scale = anim.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] });

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 1000, alignItems: 'center', justifyContent: 'center' }]} accessibilityViewIsModal>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,.6)', opacity: anim }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={dismissAppUpdate} accessibilityLabel={tr('Later')} />
      </Animated.View>
      <Animated.View style={{ width: cardW, opacity: anim, transform: [{ scale }] }}>
        <Glass style={{ borderRadius: 30, overflow: 'hidden', backgroundColor: 'rgba(22,14,26,.96)' }}>
          <LinearGradient colors={['rgba(255,64,112,.35)', 'rgba(255,64,112,0)']} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 160 }} />
          <View style={{ alignItems: 'center', paddingTop: 26, paddingHorizontal: 22 }}>
            <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: C.rose, alignItems: 'center', justifyContent: 'center', boxShadow: '0 8px 24px rgba(255,64,112,.45)' }}>
              <Icon name="sparkles" size={30} color="#fff" />
            </View>
            <Text style={{ color: C.text, fontSize: 24, fontWeight: '800', marginTop: 14, letterSpacing: -0.3 }} accessibilityRole="header">{tr('What\'s new')}</Text>
            <Text style={{ color: C.text2, fontSize: 14, marginTop: 4, textAlign: 'center' }}>{tr('A new version of KokilaMusic is ready')}</Text>
          </View>

          <ScrollView style={{ maxHeight: height * 0.4, marginTop: 18 }} contentContainerStyle={{ paddingHorizontal: 22, gap: 12 }} bounces={false}>
            {list.map((c, i) => (
              <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: 'rgba(255,255,255,.08)', alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name={c.icon ?? 'checkmark'} size={19} color={C.rose} />
                </View>
                <Text style={{ flex: 1, color: C.text, fontSize: 15, lineHeight: 20 }}>{c.text}</Text>
              </View>
            ))}
          </ScrollView>

          <View style={{ padding: 22, paddingTop: 22, gap: 6 }}>
            <Pressable onPress={applyAppUpdate} accessibilityRole="button" accessibilityLabel={tr('Restart now to update')} style={({ pressed }) => ({ height: 52, borderRadius: 26, backgroundColor: C.text, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.85 : 1 })}>
              <Text style={{ color: C.ink, fontSize: 17, fontWeight: '800' }}>{tr('Restart now')}</Text>
            </Pressable>
            <Pressable onPress={dismissAppUpdate} accessibilityRole="button" accessibilityLabel={tr('Later')} style={({ pressed }) => ({ height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
              <Text style={{ color: C.text2, fontSize: 15, fontWeight: '600' }}>{tr('Later — it installs next time you open the app')}</Text>
            </Pressable>
          </View>
        </Glass>
      </Animated.View>
    </View>
  );
}

/** "New app version": a newer APK, with what it brings and a link to download it. */
function ApkCard({ apk, onClose }: { apk: LatestApk; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const [anim] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.spring(anim, { toValue: 1, useNativeDriver: true, damping: 16, stiffness: 180, mass: 0.8 }).start();
  }, [anim]);
  const later = () => {
    snoozeApk(apk.build);
    onClose();
  };
  const lang = currentLanguage();
  const list = (apk.notes ?? []).map((c: Change) => ({ icon: c.icon, text: c.t?.[lang] || tr(c.text) }));
  const cardW = Math.min(width - 40, 380);
  const scale = anim.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] });

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 1000, alignItems: 'center', justifyContent: 'center' }]} accessibilityViewIsModal>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,.6)', opacity: anim }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={later} accessibilityLabel={tr('Later')} />
      </Animated.View>
      <Animated.View style={{ width: cardW, opacity: anim, transform: [{ scale }] }}>
        <Glass style={{ borderRadius: 30, overflow: 'hidden', backgroundColor: 'rgba(22,14,26,.96)' }}>
          <LinearGradient colors={['rgba(255,64,112,.35)', 'rgba(255,64,112,0)']} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 160 }} />
          <View style={{ alignItems: 'center', paddingTop: 26, paddingHorizontal: 22 }}>
            <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: C.rose, alignItems: 'center', justifyContent: 'center', boxShadow: '0 8px 24px rgba(255,64,112,.45)' }}>
              <Icon name="arrow.down.circle.fill" size={30} color="#fff" />
            </View>
            <Text style={{ color: C.text, fontSize: 24, fontWeight: '800', marginTop: 14, letterSpacing: -0.3, textAlign: 'center' }} accessibilityRole="header">{tr('New app version available')}</Text>
            <Text style={{ color: C.text2, fontSize: 14, marginTop: 4, textAlign: 'center' }}>{tr('Install it over this one. Your library and settings stay.')}</Text>
          </View>

          {list.length ? (
            <ScrollView style={{ maxHeight: height * 0.4, marginTop: 18 }} contentContainerStyle={{ paddingHorizontal: 22, gap: 12 }} bounces={false}>
              {list.map((c, i) => (
                <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                  <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: 'rgba(255,255,255,.08)', alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name={c.icon ?? 'checkmark'} size={19} color={C.rose} />
                  </View>
                  <Text style={{ flex: 1, color: C.text, fontSize: 15, lineHeight: 20 }}>{c.text}</Text>
                </View>
              ))}
            </ScrollView>
          ) : null}

          <View style={{ padding: 22, paddingTop: 22, gap: 6 }}>
            <Pressable onPress={() => void downloadApk(apk.url)} accessibilityRole="link" accessibilityLabel={tr('Download the new version')} style={({ pressed }) => ({ height: 52, borderRadius: 26, backgroundColor: C.text, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.85 : 1 })}>
              <Text style={{ color: C.ink, fontSize: 17, fontWeight: '800' }}>{tr('Download')}</Text>
            </Pressable>
            <Pressable onPress={later} accessibilityRole="button" accessibilityLabel={tr('Later')} style={({ pressed }) => ({ height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
              <Text style={{ color: C.text2, fontSize: 15, fontWeight: '600' }}>{tr('Later')}</Text>
            </Pressable>
          </View>
        </Glass>
      </Animated.View>
    </View>
  );
}
