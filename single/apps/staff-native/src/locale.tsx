import React, { createContext, useContext, useState } from 'react';
import * as Store from 'expo-secure-store';
import { translateRouteText, type StaffLocale } from '../../staff/src/lib/route-copy';

export const languages = [
  { id: 'en', name: 'English' },
  { id: 'pcm', name: 'Naijá' },
  { id: 'fr', name: 'Français' },
  { id: 'ar', name: 'العربية' },
];
const labels: Record<string, [string, string, string]> = {
  Home: ['Home', 'Accueil', 'الرئيسية'],
  Order: ['Order', 'Commande', 'الطلب'],
  Till: ['Cash', 'Caisse', 'الصندوق'],
  Tables: ['Tables', 'Tables', 'الطاولات'],
  Delivery: ['Deliver', 'Livraison', 'التوصيل'],
  Kitchen: ['Kitchen', 'Cuisine', 'المطبخ'],
  Bar: ['Bar', 'Bar', 'البار'],
  Manager: ['Manager', 'Gestion', 'الإدارة'],
  Finance: ['Money', 'Finances', 'المالية'],
  Reports: ['Reports', 'Rapports', 'التقارير'],
  Switch: ['Switch', 'Changer', 'تبديل'],
  Workspaces: ['Work areas', 'Espaces de travail', 'مساحات العمل'],
  'Staff sign in': ['Staff sign in', 'Connexion du personnel', 'تسجيل دخول الموظفين'],
  'Work email': ['Work email', 'E-mail professionnel', 'البريد الوظيفي'],
  Password: ['Password', 'Mot de passe', 'كلمة المرور'],
  'Badge & PIN': ['Card & PIN', 'Badge et code', 'بطاقة ورمز'],
  'Staff badge': ['Staff card', 'Badge du personnel', 'بطاقة الموظف'],
  'Sign in': ['Enter', 'Se connecter', 'تسجيل الدخول'],
  'Sign out': ['Comot', 'Déconnexion', 'خروج'],
  'New order': ['New order', 'Nouvelle commande', 'طلب جديد'],
  'Place order': ['Send order', 'Envoyer la commande', 'إرسال الطلب'],
  'Confirm order': ['Confirm order', 'Confirmer la commande', 'تأكيد الطلب'],
  'Review order': ['Check order', 'Voir la commande', 'مراجعة الطلب'],
  'Edit order': ['Change order', 'Modifier la commande', 'تعديل الطلب'],
  'Queue cash order': ['Save cash order', 'Enregistrer hors ligne', 'حفظ الطلب النقدي'],
  'All tools': ['All tools', 'Tous les outils', 'كل الأدوات'],
  'Find a workspace': ['Find work area', 'Rechercher un espace', 'البحث عن مساحة عمل'],
  'Open after sign-in': ['Open as you enter', 'Ouvrir à la connexion', 'افتح عند الدخول'],
  'Order alerts': ['Order alerts', 'Alertes de commande', 'تنبيهات الطلبات'],
  'Device lock': ['Lock device', 'Verrouillage', 'قفل الجهاز'],
  'Change outlet': ['Change outlet', 'Changer de point de vente', 'تغيير المنفذ'],
  'All pages and account settings': [
    'All pages and settings',
    'Pages et paramètres du compte',
    'الصفحات وإعدادات الحساب',
  ],
  Overview: ['Overview', 'Vue d’ensemble', 'نظرة عامة'],
  'Place an order': ['Take order', 'Prendre une commande', 'إنشاء طلب'],
  'Cashier & payments': ['Cash & payments', 'Caisse et paiements', 'الصندوق والمدفوعات'],
  'Table checks': ['Table bills', 'Additions', 'فواتير الطاولات'],
  Runner: ['Runner', 'Livraison', 'المندوب'],
  'Outlet Management': ['Manage outlets', 'Points de vente', 'إدارة المنافذ'],
  Destinations: ['Where to deliver', 'Destinations', 'الوجهات'],
  'All Products': ['All products', 'Tous les produits', 'كل المنتجات'],
  'Hotel Services': ['Hotel services', 'Services hôteliers', 'خدمات الفندق'],
  'My Reports': ['My reports', 'Mes rapports', 'تقاريري'],
  'My account security': ['My account security', 'Sécurité du compte', 'أمان الحساب'],
  Language: ['Language', 'Langue', 'اللغة'],
  Save: ['Save', 'Enregistrer', 'حفظ'],
  Cancel: ['Cancel', 'Annuler', 'إلغاء'],
  Refresh: ['Refresh', 'Actualiser', 'تحديث'],
  Print: ['Print', 'Imprimer', 'طباعة'],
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
      labels[value]?.[locale === 'pcm' ? 0 : locale === 'fr' ? 1 : 2] ??
      translateRouteText(value, locale)
    );
  }
  return <Locale.Provider value={{ locale, change, t }}>{children}</Locale.Provider>;
}
