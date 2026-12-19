import React, { createContext, useContext, useState, useEffect, forwardRef } from 'react';
import {
  StyleSheet,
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
  scale: 1,
  resize: (_v: number) => {},
  change: (_id: string) => {},
  t: (value: string) => value,
});
export const useLanguage = () => useContext(Locale);
export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [locale, set] = useState(() => selectLanguage(Store.getItem('staff.locale') || 'en'));
  const [scale, apply] = useState(() => Number(Store.getItem('staff.font')) || 1);
  function resize(value: number) {
    if ([1, 1.1, 1.2].includes(value)) {
      Store.setItem('staff.font', String(value));
      apply(value);
    }
  }
  function change(id: string) {
    if (!languages.some((l) => l.id === id)) return;
    Store.setItem('staff.locale', id);
    set(selectLanguage(id));
  }
  useEffect(() => {
    NativeModules.HotelPrinter?.translations?.(JSON.stringify(nativeLabels(locale)));
  }, [locale]);
  return (
    <Locale.Provider
      value={{ locale, change, scale, resize, t: (value) => translate(value, locale) }}
    >
      <View style={{ flex: 1, direction: locale === 'ar' ? 'rtl' : 'ltr' }}>{children}</View>
    </Locale.Provider>
  );
}
// Localize UI copy at display time. Submitted field values and order payloads stay untouched.
function enlarge(style: TextProps['style'], scale: number) {
  if (scale === 1) return;
  const flat = StyleSheet.flatten(style);
  return {
    fontSize: (flat?.fontSize ?? 14) * scale,
    ...(flat?.lineHeight ? { lineHeight: flat.lineHeight * scale } : {}),
  };
}
export function Text({ style, children, verbatim, ...props }: TextProps & { verbatim?: boolean }) {
  const { t, locale, scale } = useLanguage();
  const render = (child: React.ReactNode) =>
    typeof child === 'string' && !verbatim ? t(child) : child;
  return (
    <NativeText
      {...props}
      style={[
        style,
        enlarge(style, scale),
        locale === 'ar' && { writingDirection: 'rtl', letterSpacing: 0, fontFamily: 'sans-serif' },
      ]}
    >
      {Array.isArray(children) ? children.map(render) : render(children)}
    </NativeText>
  );
}
export type TextInput = NativeInput;
export const TextInput = forwardRef<NativeInput, TextInputProps>((props, ref) => {
  const { t, locale, scale } = useLanguage();
  return (
    <NativeInput
      {...props}
      ref={ref}
      style={[
        props.style,
        enlarge(props.style, scale),
        locale === 'ar' && { textAlign: 'right', fontFamily: 'sans-serif' },
      ]}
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
