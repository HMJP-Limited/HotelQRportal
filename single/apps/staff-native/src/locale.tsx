import React, { createContext, useContext, useState } from 'react';
import * as Store from 'expo-secure-store';
import { translateRouteText, type StaffLocale } from '../../staff/src/lib/route-copy';

export const languages = [
  { id: 'en', name: 'English' },
  { id: 'pcm', name: 'Naijá' },
  { id: 'fr', name: 'Français' },
  { id: 'ar', name: 'العربية' },
];
const Locale = createContext({
  locale: 'en' as StaffLocale,
  change: (_id: string) => {},
  t: (value: string) => value,
});
export const useLanguage = () => useContext(Locale);
export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [locale, set] = useState<StaffLocale>(
    () =>
      (languages.find((l) => l.id === Store.getItem('staff.locale'))?.id as StaffLocale) || 'en',
  );
  function change(id: string) {
    if (!languages.some((l) => l.id === id)) return;
    Store.setItem('staff.locale', id);
    set(id as StaffLocale);
  }
  function t(value: string) {
    if (locale === 'en') return value;
    return translateRouteText(value, locale);
  }
  return <Locale.Provider value={{ locale, change, t }}>{children}</Locale.Provider>;
}
