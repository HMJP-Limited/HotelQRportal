import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { textDirection } from '@hotelqr/contracts';
import { translateRouteText, type StaffLocale } from './route-copy.js';

const en = {
  'nav.overview': 'Overview',
  'nav.catalog': 'Catalog & QR',
  'nav.kitchen': 'Kitchen',
  'nav.runner': 'Runner',
  'nav.manager': 'Manager',
  'nav.audit': 'Audit',
  'nav.privacy': 'Privacy',
  'nav.security': 'Security',
  'nav.team': 'Staff team',
  'nav.label': 'Staff navigation',
  'nav.expandSidebar': 'Expand sidebar',
  'nav.collapseSidebar': 'Collapse sidebar',
  'account.signOut': 'Sign out',
  'account.fallback': 'Staff user',
  'layout.label': 'Workspace layout',
  'layout.auto': 'Automatic (screen size)',
  'layout.compact': 'Compact',
  'layout.full': 'Full',
  'locale.label': 'Dashboard language',
  'login.eyebrow': 'Hotel operations',
  'login.title': 'HotelQR Staff',
  'login.body': 'Sign in to manage menus, QR cards, and service.',
  'login.email': 'Email or phone number',
  'login.invalidIdentifier': 'Enter a valid email address or phone number.',
  'login.password': 'Password',
  'login.mfaCode': 'Authenticator code',
  'login.mfaRequired': 'Enter the six-digit code from your authenticator.',
  'login.mfaEnroll': 'Add this secret to your authenticator, then enter its six-digit code.',
  'login.mfaOpen': 'Open authenticator',
  'login.signIn': 'Sign in',
  'login.signingIn': 'Signing in…',
  'login.failed': 'Sign-in failed',
  'login.or': 'or',
  'login.sso': 'Continue with company SSO',
} as const;

type Key = keyof typeof en;
const localeKey = 'hotelqr.staff.locale';
const translations: Record<Exclude<StaffLocale, 'en'>, Partial<Record<Key, string>>> = {
  pcm: {
    'nav.overview': 'Overview',
    'nav.catalog': 'Food & QR',
    'nav.kitchen': 'Kitchen',
    'nav.runner': 'Delivery',
    'nav.manager': 'Manager',
    'nav.audit': 'Audit',
    'nav.privacy': 'Privacy',
    'nav.security': 'Security',
    'nav.team': 'Staff team',
    'nav.label': 'Staff menu',
    'nav.expandSidebar': 'Open side menu',
    'nav.collapseSidebar': 'Close side menu',
    'account.signOut': 'Comot',
    'account.fallback': 'Staff person',
    'layout.label': 'Workspace layout',
    'layout.auto': 'Automatic (screen size)',
    'layout.compact': 'Compact',
    'layout.full': 'Full',
    'locale.label': 'Dashboard language',
    'login.eyebrow': 'Hotel work',
    'login.title': 'HotelQR Staff',
    'login.body': 'Sign in make you manage food, QR card, and service.',
    'login.email': 'Email or phone number',
    'login.invalidIdentifier': 'Enter correct email or phone number.',
    'login.password': 'Password',
    'login.mfaCode': 'Authenticator code',
    'login.mfaRequired': 'Put the six number code from your authenticator.',
    'login.mfaEnroll': 'Add this secret for authenticator, then put the six number code.',
    'login.mfaOpen': 'Open authenticator',
    'login.signIn': 'Sign in',
    'login.signingIn': 'E dey sign in…',
    'login.failed': 'Sign-in no work',
    'login.or': 'or',
    'login.sso': 'Continue with company SSO',
  },
  fr: {
    'nav.overview': 'Vue générale',
    'nav.catalog': 'Catalogue et QR',
    'nav.kitchen': 'Cuisine',
    'nav.runner': 'Livraison',
    'nav.manager': 'Gestion',
    'nav.audit': 'Audit',
    'nav.privacy': 'Confidentialité',
    'nav.security': 'Sécurité',
    'nav.team': 'Équipe',
    'nav.label': 'Navigation du personnel',
    'nav.expandSidebar': 'Afficher la barre latérale',
    'nav.collapseSidebar': 'Masquer la barre latérale',
    'account.signOut': 'Se déconnecter',
    'account.fallback': 'Membre du personnel',
    'layout.label': 'Disposition de l’espace de travail',
    'layout.auto': 'Automatique (taille de l’écran)',
    'layout.compact': 'Compacte',
    'layout.full': 'Complète',
    'locale.label': 'Langue du tableau de bord',
    'login.eyebrow': 'Opérations hôtelières',
    'login.title': 'Personnel HotelQR',
    'login.body': 'Connectez-vous pour gérer les menus, les cartes QR et le service.',
    'login.email': 'E-mail ou numéro de téléphone',
    'login.invalidIdentifier': 'Entrez une adresse e-mail ou un numéro de téléphone valide.',
    'login.password': 'Mot de passe',
    'login.mfaCode': 'Code de l’authentificateur',
    'login.mfaRequired': 'Saisissez le code à six chiffres de l’authentificateur.',
    'login.mfaEnroll':
      'Ajoutez ce secret à l’authentificateur, puis saisissez son code à six chiffres.',
    'login.mfaOpen': 'Ouvrir l’authentificateur',
    'login.signIn': 'Se connecter',
    'login.signingIn': 'Connexion…',
    'login.failed': 'Échec de la connexion',
    'login.or': 'ou',
    'login.sso': "Continuer avec l'authentification de l’entreprise",
  },
  ar: {
    'nav.overview': 'نظرة عامة',
    'nav.catalog': 'الكتالوج ورمز QR',
    'nav.kitchen': 'المطبخ',
    'nav.runner': 'التوصيل',
    'nav.manager': 'الإدارة',
    'nav.audit': 'التدقيق',
    'nav.privacy': 'الخصوصية',
    'nav.security': 'الأمان',
    'nav.team': 'فريق العمل',
    'nav.label': 'تنقل الموظفين',
    'nav.expandSidebar': 'إظهار الشريط الجانبي',
    'nav.collapseSidebar': 'إخفاء الشريط الجانبي',
    'account.signOut': 'تسجيل الخروج',
    'account.fallback': 'موظف',
    'layout.label': 'تخطيط مساحة العمل',
    'layout.auto': 'تلقائي (حجم الشاشة)',
    'layout.compact': 'مضغوط',
    'layout.full': 'كامل',
    'locale.label': 'لغة لوحة التحكم',
    'login.eyebrow': 'عمليات الفندق',
    'login.title': 'موظفو HotelQR',
    'login.body': 'سجّل الدخول لإدارة القوائم وبطاقات QR والخدمة.',
    'login.email': 'البريد الإلكتروني أو رقم الهاتف',
    'login.invalidIdentifier': 'أدخل بريدًا إلكترونيًا أو رقم هاتف صالحًا.',
    'login.password': 'كلمة المرور',
    'login.mfaCode': 'رمز المصادقة',
    'login.mfaRequired': 'أدخل الرمز المكوّن من ستة أرقام من تطبيق المصادقة.',
    'login.mfaEnroll': 'أضف هذا السر إلى تطبيق المصادقة، ثم أدخل الرمز المكوّن من ستة أرقام.',
    'login.mfaOpen': 'فتح تطبيق المصادقة',
    'login.signIn': 'تسجيل الدخول',
    'login.signingIn': 'جارٍ تسجيل الدخول…',
    'login.failed': 'فشل تسجيل الدخول',
    'login.or': 'أو',
    'login.sso': 'المتابعة باستخدام تسجيل دخول الشركة',
  },
};

interface I18nContextValue {
  locale: StaffLocale;
  setLocale: (locale: StaffLocale) => void;
  t: (key: Key) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function StaffI18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<StaffLocale>('en');
  useEffect(() => {
    const stored = localStorage.getItem(localeKey);
    if (stored === 'en' || stored === 'pcm' || stored === 'fr' || stored === 'ar') {
      document.documentElement.lang = stored === 'pcm' ? 'en-NG' : stored;
      document.documentElement.dir = textDirection(stored);
      setLocaleState(stored);
    }
  }, []);
  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale: (next) => {
        localStorage.setItem(localeKey, next);
        document.documentElement.lang = next === 'pcm' ? 'en-NG' : next;
        document.documentElement.dir = textDirection(next);
        setLocaleState(next);
      },
      t: (key) => (locale === 'en' ? en[key] : (translations[locale][key] ?? en[key])),
    }),
    [locale],
  );
  return (
    <I18nContext.Provider value={value}>
      {children}
      <RouteCopyLocalizer locale={locale} />
    </I18nContext.Provider>
  );
}

const textState = new WeakMap<Text, { source: string; rendered: string }>();
const attributeState = new WeakMap<Element, Map<string, { source: string; rendered: string }>>();

function RouteCopyLocalizer({ locale }: { locale: StaffLocale }) {
  useEffect(() => {
    const localize = (root: Node) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const nodes: Text[] = [];
      if (root.nodeType === Node.TEXT_NODE) nodes.push(root as Text);
      while (walker.nextNode()) nodes.push(walker.currentNode as Text);
      for (const node of nodes) {
        if (node.parentElement?.closest('script, style')) continue;
        const current = node.data;
        const prior = textState.get(node);
        const source = prior && current === prior.rendered ? prior.source : current;
        const rendered = replaceCore(source, locale);
        textState.set(node, { source, rendered });
        if (current !== rendered) node.data = rendered;
      }
      const elements = root instanceof Element ? [root, ...root.querySelectorAll('*')] : [];
      for (const element of elements) {
        const states = attributeState.get(element) ?? new Map();
        for (const name of ['aria-label', 'placeholder', 'title']) {
          const current = element.getAttribute(name);
          if (!current) continue;
          const prior = states.get(name);
          const source = prior && current === prior.rendered ? prior.source : current;
          const rendered = translateRouteText(source, locale);
          states.set(name, { source, rendered });
          if (current !== rendered) element.setAttribute(name, rendered);
        }
        attributeState.set(element, states);
      }
    };
    let queued = false;
    const apply = () => {
      queued = false;
      localize(document.body);
    };
    apply();
    const observer = new MutationObserver(() => {
      if (queued) return;
      queued = true;
      queueMicrotask(apply);
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['aria-label', 'placeholder', 'title'],
    });
    return () => observer.disconnect();
  }, [locale]);
  return null;
}

function replaceCore(value: string, locale: StaffLocale) {
  const match = value.match(/^(\s*)(.*?)(\s*)$/s);
  if (!match) return value;
  return `${match[1]}${translateRouteText(match[2], locale)}${match[3]}`;
}

export function useStaffI18n() {
  const value = useContext(I18nContext);
  if (!value) throw new Error('StaffI18nProvider is required');
  return value;
}

export function StaffLocaleSelect() {
  const { locale, setLocale, t } = useStaffI18n();
  return (
    <label className="staff-locale-select">
      <span className="sr-only">{t('locale.label')}</span>
      <select
        aria-label={t('locale.label')}
        value={locale}
        onChange={(event) => setLocale(event.currentTarget.value as StaffLocale)}
      >
        <option value="en">English</option>
        <option value="pcm">Naijá Pidgin</option>
        <option value="fr">Français</option>
        <option value="ar">العربية</option>
      </select>
    </label>
  );
}
