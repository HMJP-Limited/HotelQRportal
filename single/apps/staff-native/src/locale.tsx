import React, { createContext, useContext, useState, useEffect, forwardRef } from 'react';
import {
  View,
  NativeModules,
  Text as NativeText,
  TextInput as NativeInput,
  Pressable as NativePressable,
  type TextProps,
  type TextInputProps,
  type PressableProps,
} from 'react-native';
import * as Store from 'expo-secure-store';
import { appLanguage, nativeLabels, selectLanguage, translate, languages } from './i18n';
export { languages };
const Locale = createContext({
  locale: appLanguage(),
  change: (_id: string) => {},
  t: (value: string) => value,
});
export const useLanguage = () => useContext(Locale);
export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [locale, set] = useState(() => selectLanguage(Store.getItem('staff.locale') || 'en'));
  function change(id: string) {
    if (!languages.some((l) => l.id === id)) return;
    Store.setItem('staff.locale', id);
    set(selectLanguage(id));
  }
  useEffect(() => {
    NativeModules.HotelPrinter?.translations?.(JSON.stringify(nativeLabels(locale)));
  }, [locale]);
  return (
    <Locale.Provider value={{ locale, change, t: (value) => translate(value, locale) }}>
      <View style={{ flex: 1, direction: locale === 'ar' ? 'rtl' : 'ltr' }}>{children}</View>
    </Locale.Provider>
  );
}
// Localize UI copy at display time. Submitted field values and order payloads stay untouched.
export function Text({ style, children, verbatim, ...props }: TextProps & { verbatim?: boolean }) {
  const { t, locale } = useLanguage();
  const render = (child: React.ReactNode) =>
    typeof child === 'string' && !verbatim ? t(child) : child;
  return (
    <NativeText
      {...props}
      style={[
        style,
        locale === 'ar' && { writingDirection: 'rtl', letterSpacing: 0, fontFamily: 'sans-serif' },
      ]}
    >
      {Array.isArray(children) ? children.map(render) : render(children)}
    </NativeText>
  );
}
export type TextInput = NativeInput;
export const TextInput = forwardRef<NativeInput, TextInputProps>((props, ref) => {
  const { t, locale } = useLanguage();
  return (
    <NativeInput
      {...props}
      ref={ref}
      style={[props.style, locale === 'ar' && { textAlign: 'right', fontFamily: 'sans-serif' }]}
      placeholder={props.placeholder && t(props.placeholder)}
      accessibilityLabel={props.accessibilityLabel && t(props.accessibilityLabel)}
    />
  );
});
export function Pressable(props: PressableProps) {
  const { t } = useLanguage();
  return (
    <NativePressable
      {...props}
      accessibilityLabel={props.accessibilityLabel && t(props.accessibilityLabel)}
      accessibilityHint={props.accessibilityHint && t(props.accessibilityHint)}
    />
  );
}
export { Alert } from './localized-alert';
