import { describe, it, expect, afterEach } from 'vitest';
import { nativeLabels, translate, formats, selectLanguage, appLanguage } from './i18n';
import { messages } from './messages';

describe('Pilot staff languages', () => {
  afterEach(() => {
    selectLanguage('en');
  });
  it('ships three translations for every source message', () => {
    for (const [source, values] of Object.entries(messages)) {
      expect(values.length, source).toBe(3);
      for (const value of values) {
        expect(value.trim(), source).not.toBe('');
        expect(value, source).not.toMatch(/[⁇▁�]/);
      }
    }
  });
  it.each(['ar', 'fr', 'pcm'] as const)(
    'uses the same locale for native and app alerts in %s',
    (lang) => {
      selectLanguage(lang);
      const native = nativeLabels(lang);
      for (const key of [
        'Supervisor review needed',
        'Open HotelQR Staff to review your queue.',
        'Payments awaiting review',
      ]) {
        expect(native[key]).toBe(translate(key));
        expect(native[key]).not.toBe(key);
      }
      expect(translate('Payments awaiting review · 27')).toBe(
        native['Payments awaiting review'] + ' · 27',
      );
      expect(translate('TDH-10499')).toBe('TDH-10499');
      expect(translate('₦1,234.50')).toBe('₦1,234.50');
      expect(translate('')).toBe('');
    },
  );
  it('keeps the previous language when a stored choice is invalid', () => {
    selectLanguage('ar');
    selectLanguage('unsupported');
    expect(appLanguage()).toBe('ar');
    expect(formats()).toBe('ar-EG');
    selectLanguage('en');
    expect(translate('Supervisor alerts')).toBe('Supervisor alerts');
  });
});
