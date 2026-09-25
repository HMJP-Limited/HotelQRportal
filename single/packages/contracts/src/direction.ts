export type TextDirection = 'ltr' | 'rtl';

const RTL_LANGUAGES = new Set(['ar', 'fa', 'he', 'ur']);

export function textDirection(language: string): TextDirection {
  return RTL_LANGUAGES.has(language.trim().toLowerCase().split('-')[0] ?? '') ? 'rtl' : 'ltr';
}

export function isRtlLanguage(language: string) {
  return textDirection(language) === 'rtl';
}
