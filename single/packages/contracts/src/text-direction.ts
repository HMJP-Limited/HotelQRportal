/** BCP-47 language direction. Locale validation remains the caller's responsibility. */
export function textDirection(locale: string): 'ltr' | 'rtl' {
  const language = locale.toLowerCase().split('-')[0];
  return ['ar', 'fa', 'he', 'ur', 'ps', 'dv', 'yi'].includes(language) ? 'rtl' : 'ltr';
}
