import React, { createContext, useContext, useState } from 'react';
import * as Store from 'expo-secure-store';
import { translateRouteText, type StaffLocale } from '../../staff/src/lib/route-copy';

export const languages = [
  { id: 'en', name: 'English' },
  { id: 'pcm', name: 'Naijá' },
  { id: 'fr', name: 'Français' },
  { id: 'ar', name: 'العربية' },
];
const local: Record<string, string[]> = {
  'Sync centre': ['Sync centre', 'Synchronisation', 'المزامنة'],
  'Pending work': ['Work wey remain', 'En attente', 'العمل المعلق'],
  Printing: ['Printing', 'Impression', 'الطباعة'],
  'Shift readiness': ['Shift check', 'Contrôle de service', 'جاهزية الوردية'],
  Equipment: ['Equipment', 'Équipement', 'المعدات'],
  'Check device health': ['Check device', 'Vérifier l’appareil', 'تحقق من الجهاز'],
  'Retry receipt preparation': ['Try receipt again', 'Repréparer le reçu', 'إعادة تجهيز الإيصال'],
  'Review print queue': ['Check print queue', 'File d’impression', 'قائمة الطباعة'],
  'Scan SKU': ['Scan product', 'Scanner le produit', 'مسح المنتج'],
  'Confirm output': ['Confirm print', 'Confirmer la sortie', 'تأكيد الطباعة'],
  'No output': ['Nothing print', 'Aucune sortie', 'لم تتم الطباعة'],
  'Compare previous period': [
    'Compare last period',
    'Comparer la période précédente',
    'مقارنة الفترة السابقة',
  ],
  Seen: ['Don see', 'Vu', 'تمت المشاهدة'],
  New: ['New', 'Nouveau', 'جديد'],
  Appearance: ['How e look', 'Apparence', 'المظهر'],
  'Keep screen awake': ['Keep screen on', 'Garder l’écran allumé', 'إبقاء الشاشة مضاءة'],
  Board: ['Board', 'Tableau', 'لوحة'],
  'Review original': ['Check original', 'Voir l’original', 'عرض الأصل'],
  'Supervisor approvals': ['Supervisor approval', 'Approbations', 'الموافقات'],
};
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
    return (
      local[value]?.[languages.findIndex((l) => l.id === locale) - 1] ??
      translateRouteText(value, locale)
    );
  }
  return <Locale.Provider value={{ locale, change, t }}>{children}</Locale.Provider>;
}
