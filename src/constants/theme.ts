import { Platform } from 'react-native';

/** Design tokens taken from the Liquid Glass canvas (Ink, white glass, rose). */
export const C = {
  ink: '#06060A',
  ink2: '#0E0E14',
  card: 'rgba(255,255,255,0.065)',
  cardBorder: 'rgba(255,255,255,0.09)',
  glass: 'rgba(255,255,255,0.12)',
  text: '#FFFFFF',
  text2: 'rgba(255,255,255,0.62)',
  text3: 'rgba(255,255,255,0.42)',
  rose: '#FF5C7A',
  roseSoft: '#FF8FA3',
  danger: '#FF6B81',
  mint: '#6EF2C2',
  amber: '#FFA53D',
  hairline: 'rgba(255,255,255,0.08)',
};

/** Dark or AMOLED (true black). Applied at startup, before the first screen renders. */
export function applyTheme(theme: 'dark' | 'amoled') {
  C.ink = theme === 'amoled' ? '#000000' : '#06060A';
  C.ink2 = theme === 'amoled' ? '#08080A' : '#0E0E14';
}

export const R = { s: 8, m: 14, l: 22, xl: 32, pill: 999 } as const;

export const Font = {
  display: Platform.select({ ios: 'system-ui', default: undefined }),
  mono: Platform.select({ ios: 'ui-monospace', default: 'monospace' }),
};

export const Type = {
  largeTitle: { fontSize: 32, fontWeight: '800' as const, letterSpacing: -0.8, color: C.text },
  title: { fontSize: 24, fontWeight: '800' as const, letterSpacing: -0.5, color: C.text },
  headline: { fontSize: 17, fontWeight: '700' as const, color: C.text },
  body: { fontSize: 16, fontWeight: '500' as const, color: C.text },
  sub: { fontSize: 13, fontWeight: '500' as const, color: C.text2 },
  caption: { fontSize: 12, fontWeight: '700' as const, letterSpacing: 0.6, color: C.roseSoft },
};

export const MOOD_COLORS = ['#7C4DFF', '#FF7043', '#26A69A', '#EC407A', '#5C6BC0', '#FFB300', '#43A047', '#8D6E63', '#29B6F6', '#AB47BC'];
