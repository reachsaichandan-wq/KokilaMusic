import type { ReactNode } from 'react';
import { Alert, View } from 'react-native';

import { DetailScreen } from './detail';
import { Text } from './text';
import { C } from '@/constants/theme';
import type { PlayerStyle } from '@/lib/settings';

import { tr } from '@/lib/i18n';
export const STYLE_NAMES: Record<PlayerStyle, string> = { ytm: tr('Music'), aurora: 'Aurora', glass: tr('Poster'), classic: tr('Classic'), expressive: tr('Expressive'), waveform: tr('Waveform'), spotify: 'Spotify' };

/** Frame for Settings and its sub-pages: back button, large title, padded body. */
export function SettingsPage({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <DetailScreen right={right}>
      <Text accessibilityRole="header" style={{ color: C.text, fontSize: 32, fontWeight: '800', letterSpacing: -0.8, paddingHorizontal: 16 }}>{title}</Text>
      <View style={{ paddingHorizontal: 16 }}>{children}</View>
    </DetailScreen>
  );
}

export const Cap = ({ children }: { children: string }) => (
  <Text style={{ color: C.text2, fontSize: 12, fontWeight: '700', letterSpacing: 0.8, marginTop: 26, marginBottom: 10, paddingHorizontal: 4 }}>{children}</Text>
);

export const Note = ({ children }: { children: ReactNode }) => (
  <Text style={{ color: C.text3, fontSize: 13, lineHeight: 18, marginTop: 10, paddingHorizontal: 4 }}>{children}</Text>
);

export function choose<T extends string | number>(title: string, options: [T, string][], onPick: (v: T) => void) {
  Alert.alert(title, undefined, [...options.map(([v, label]) => ({ text: label, onPress: () => onPick(v) })), { text: tr('Cancel'), style: 'cancel' as const }]);
}

export const confirmDelete = (title: string, body: string, action: () => void, verb = 'Delete') =>
  Alert.alert(title, body, [{ text: tr('Cancel'), style: 'cancel' }, { text: verb, style: 'destructive', onPress: action }]);
