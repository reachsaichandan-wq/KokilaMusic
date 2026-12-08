import { DevSettings, I18nManager, Platform } from 'react-native';
import * as Updates from 'expo-updates';

import { kvGet } from './db';

// App UI translations. `tr('English text')` returns the text in the chosen language, falling back
// to English for anything not translated yet. The setting is read straight from storage on first
// use (not from the settings store), because module-level constants call tr() at import time,
// before the store is hydrated. Changing the language reloads the JS so everything is redrawn.

export interface Language {
  code: string;
  /** Name in its own language, shown in the picker. */
  name: string;
  /** Name in English. */
  english: string;
  rtl?: boolean;
}

/** Codes are also sent to YouTube as `hl`, so they stay plain ISO 639-1. */
export const LANGUAGES: Language[] = [
  { code: 'en', name: 'English', english: 'English' },
  { code: 'hi', name: 'हिन्दी', english: 'Hindi' },
  { code: 'te', name: 'తెలుగు', english: 'Telugu' },
  { code: 'ta', name: 'தமிழ்', english: 'Tamil' },
  { code: 'kn', name: 'ಕನ್ನಡ', english: 'Kannada' },
  { code: 'ml', name: 'മലയാളം', english: 'Malayalam' },
  { code: 'bn', name: 'বাংলা', english: 'Bengali' },
  { code: 'mr', name: 'मराठी', english: 'Marathi' },
  { code: 'gu', name: 'ગુજરાતી', english: 'Gujarati' },
  { code: 'pa', name: 'ਪੰਜਾਬੀ', english: 'Punjabi' },
  { code: 'ur', name: 'اردو', english: 'Urdu', rtl: true },
  { code: 'es', name: 'Español', english: 'Spanish' },
  { code: 'fr', name: 'Français', english: 'French' },
  { code: 'de', name: 'Deutsch', english: 'German' },
  { code: 'pt', name: 'Português', english: 'Portuguese' },
  { code: 'ar', name: 'العربية', english: 'Arabic', rtl: true },
  { code: 'ja', name: '日本語', english: 'Japanese' },
  { code: 'ko', name: '한국어', english: 'Korean' },
  { code: 'id', name: 'Bahasa Indonesia', english: 'Indonesian' },
  { code: 'vi', name: 'Tiếng Việt', english: 'Vietnamese' },
];

type Dict = Record<string, string>;

// Each dictionary is required only when its language is in use.
const LOADERS: Record<string, () => Dict> = {
  hi: () => require('../i18n/hi.json'),
  te: () => require('../i18n/te.json'),
  ta: () => require('../i18n/ta.json'),
  kn: () => require('../i18n/kn.json'),
  ml: () => require('../i18n/ml.json'),
  bn: () => require('../i18n/bn.json'),
  mr: () => require('../i18n/mr.json'),
  gu: () => require('../i18n/gu.json'),
  pa: () => require('../i18n/pa.json'),
  ur: () => require('../i18n/ur.json'),
  es: () => require('../i18n/es.json'),
  fr: () => require('../i18n/fr.json'),
  de: () => require('../i18n/de.json'),
  pt: () => require('../i18n/pt.json'),
  ar: () => require('../i18n/ar.json'),
  ja: () => require('../i18n/ja.json'),
  ko: () => require('../i18n/ko.json'),
  id: () => require('../i18n/id.json'),
  vi: () => require('../i18n/vi.json'),
};

const supported = (code: string | undefined) => (code && LANGUAGES.some((l) => l.code === code) ? code : undefined);

/** The phone's language if the app has it, else English. Used only before the user picks one. */
export function deviceLanguage(): string {
  const tags: (string | undefined)[] = [];
  try {
    tags.push(Intl.DateTimeFormat().resolvedOptions().locale);
  } catch {}
  try {
    tags.push((I18nManager.getConstants?.() as { localeIdentifier?: string } | undefined)?.localeIdentifier);
  } catch {}
  if (Platform.OS === 'web' && typeof navigator !== 'undefined') tags.push(navigator.language);
  for (const tag of tags) {
    const code = supported(tag?.split(/[-_]/)[0]?.toLowerCase());
    if (code) return code;
  }
  return 'en';
}

let lang: string | undefined;
let dict: Dict | null = null;

/** The UI language in use (fixed until the next reload). */
export function currentLanguage(): string {
  if (lang) return lang;
  let saved: string | undefined;
  try {
    saved = kvGet<{ language?: string }>('settings', {}).language;
  } catch {}
  lang = supported(saved) ?? deviceLanguage();
  try {
    dict = LOADERS[lang]?.() ?? null;
  } catch {
    dict = null;
  }
  return lang;
}

export const isRTL = (code = currentLanguage()) => !!LANGUAGES.find((l) => l.code === code)?.rtl;

/** Translates an English UI string. `{name}` placeholders are filled from `vars`. */
export function tr(text: string, vars?: Record<string, string | number>): string {
  if (!lang) currentLanguage();
  let out = (dict && dict[text]) || text;
  if (vars) out = out.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
  return out;
}

/** Keeps the native layout direction in step with the language (takes effect on the next start). */
export function syncDirection(code = currentLanguage()) {
  const rtl = isRTL(code);
  try {
    I18nManager.allowRTL(rtl);
    if (I18nManager.isRTL !== rtl) I18nManager.forceRTL(rtl);
  } catch {}
}

/** Reloads the app so every screen is drawn again in the new language. */
export async function reloadForLanguage(code: string) {
  syncDirection(code);
  try {
    await Updates.reloadAsync();
    return;
  } catch {}
  try {
    DevSettings.reload();
  } catch {}
  if (Platform.OS === 'web' && typeof location !== 'undefined') location.reload();
}
