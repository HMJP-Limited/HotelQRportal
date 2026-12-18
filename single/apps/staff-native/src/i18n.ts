import { translateRouteText, type StaffLocale } from '../../staff/src/lib/route-copy';
import { labels } from '../../staff/src/lib/shared-labels';
import { messages } from './messages';
export const languages = [
  { id: 'en', name: 'English' },
  { id: 'pcm', name: 'Naijá' },
  { id: 'fr', name: 'Français' },
  { id: 'ar', name: 'العربية' },
] as const;
let current: StaffLocale = 'en';
export function selectLanguage(id: string) {
  const locale = languages.find((l) => l.id === id)?.id;
  if (locale) current = locale;
  return current;
}
export const appLanguage = () => current;
export const formats = () => ({ en: 'en-NG', pcm: 'en-NG', fr: 'fr-FR', ar: 'ar-EG' })[current];
function lookup(key: string, lang: StaffLocale) {
  if (lang === 'en') return key;
  const slot = lang === 'pcm' ? 0 : lang === 'fr' ? 1 : 2;
  if (Object.hasOwn(messages, key)) return messages[key]![slot];
  return translateRouteText(key, lang);
}
export function translate(input: string, lang: StaffLocale = current): string {
  if (lang === 'en' || typeof input !== 'string' || !input || !/[a-zA-Z]/.test(input)) return input;
  if (
    /^(placed|accepted|preparing|in_progress|ready|collected|delivered|cancelled|paid|unpaid|captured|pending|completed|failed|refunded|voided|approved|rejected|closed)$/.test(
      input,
    )
  ) {
    return lookup(input[0]!.toUpperCase() + input.slice(1).replaceAll('_', ' '), lang);
  }
  const fragment = (part: string) => {
    const key = part.trim();
    if (!key) return part;
    const exact = lookup(key, lang);
    if (key !== exact) return part.replace(key, () => exact);
    const result = key.replace(
      /^(\d+[%×]?\s+)?(.+?)(\s+[·:×]?\s*\d+[+%]?|[?:…])?$/,
      (_match, start, body, end) => (start ?? '') + lookup(body.trim(), lang) + (end ?? ''),
    );
    if (result !== key) return part.replace(key, () => result);
    for (const prefix of [
      'Staff app ',
      'Room ',
      'Table ',
      'Order #',
      'Order ',
      'Receipt #',
      'Retry Mark seen · ',
      'Check selection for ',
      'App updates · ',
      'Expires ',
      'Downloading · ',
      'Verified · ',
      'Assigned to ',
      'View ',
      'Remove ',
      'Edit ',
      'Pay ',
      'Confirm ',
      'Print ',
      'Search ',
      'Add ',
    ]) {
      if (key.startsWith(prefix))
        return part.replace(
          key,
          () => lookup(prefix.trim(), lang) + ' ' + key.slice(prefix.length),
        );
    }
    return part;
  };
  const direct = lookup(input.trim(), lang);
  if (direct !== input.trim()) return input.replace(input.trim(), () => direct);
  return input
    .split(/(\s*·\s*|\n|: |, )/)
    .map(fragment)
    .join('');
}
export function nativeLabels(locale: StaffLocale) {
  const keys = new Set([...Object.keys(messages), ...Object.keys(labels)]);
  return Object.fromEntries(
    [...keys].filter((k) => k.length < 160).map((k) => [k, lookup(k, locale)]),
  );
}
