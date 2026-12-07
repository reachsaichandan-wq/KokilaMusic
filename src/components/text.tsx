import type { ComponentProps } from 'react';
import { Text as RNText, TextInput as RNTextInput, StyleSheet, type TextProps, type TextStyle } from 'react-native';

/** Inter, as in the design. Each weight is its own family so Android renders true weights. */
export const INTER: Record<string, string> = {
  '100': 'Inter_400Regular',
  '200': 'Inter_400Regular',
  '300': 'Inter_400Regular',
  '400': 'Inter_400Regular',
  normal: 'Inter_400Regular',
  '500': 'Inter_500Medium',
  '600': 'Inter_600SemiBold',
  '650': 'Inter_600SemiBold',
  '700': 'Inter_700Bold',
  bold: 'Inter_700Bold',
  '800': 'Inter_800ExtraBold',
  '900': 'Inter_900Black',
};

function withInter(style: TextProps['style']) {
  const flat = (StyleSheet.flatten(style) ?? {}) as TextStyle;
  if (flat.fontFamily && !flat.fontFamily.startsWith('Inter')) return style;
  const family = INTER[String(flat.fontWeight ?? '400')] ?? 'Inter_400Regular';
  return [style, { fontFamily: family, fontWeight: 'normal' as const }];
}

// React 19: `ref` arrives as an ordinary prop and is passed through by the spread.
export function Text(props: ComponentProps<typeof RNText>) {
  return <RNText {...props} style={withInter(props.style)} />;
}

export function TextInput(props: ComponentProps<typeof RNTextInput>) {
  return <RNTextInput {...props} style={withInter(props.style)} />;
}
