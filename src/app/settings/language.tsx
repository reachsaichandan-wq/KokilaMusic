import { useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { Note, SettingsPage } from '@/components/settings-page';
import { Group, Icon, Row } from '@/components/ui';
import { C } from '@/constants/theme';
import { currentLanguage, LANGUAGES, reloadForLanguage, tr } from '@/lib/i18n';
import { useSettings } from '@/lib/settings';
import { configureClient } from '@/lib/yt/client';

/** App language. Picking one saves it and reloads the app so every screen is redrawn. */
export default function LanguageSettings() {
  const s = useSettings();
  const active = currentLanguage();
  const [busy, setBusy] = useState<string | null>(null);

  const pick = (code: string) => {
    if (code === active || busy) return;
    setBusy(code);
    s.set('language', code);
    configureClient({ lang: code, location: s.location });
    // Let the spinner show before the reload.
    setTimeout(() => reloadForLanguage(code), 150);
  };

  return (
    <SettingsPage title={tr('Language')}>
      <Group>
        {LANGUAGES.map((l, i) => {
          const on = l.code === active;
          return (
            <Row
              key={l.code}
              first={i === 0}
              title={l.name}
              sub={l.name === l.english ? undefined : l.english}
              onPress={() => pick(l.code)}
              right={busy === l.code ? <ActivityIndicator color={C.rose} /> : on ? <Icon name="checkmark" size={18} color={C.rose} /> : <></>}
            />
          );
        })}
      </Group>
      <Note>{tr('Changes the app and the language of YouTube Music content. The app restarts to apply it.')}</Note>
    </SettingsPage>
  );
}
