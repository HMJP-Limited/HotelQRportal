import * as Store from 'expo-secure-store';
import { Appearance } from 'react-native';
const listeners = new Set<() => void>();
export let theme = '',
  night = false,
  primary = '',
  surface = '';
export function subscribeAppearance(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function updateAppearance() {
  const pref = Store.getItem('staff.theme') ?? 'heritage';
  theme = pref === 'auto' ? (Appearance.getColorScheme() === 'dark' ? 'night' : 'heritage') : pref;
  night = theme === 'night';
  primary = night
    ? '#28634f'
    : theme === 'ocean'
      ? '#21559a'
      : theme === 'plum'
        ? '#694072'
        : '#2d624f';
  surface = night
    ? '#1a2c31'
    : theme === 'ocean'
      ? '#ffffff'
      : theme === 'plum'
        ? '#fffbff'
        : '#fffdf8';
  listeners.forEach((fn) => fn());
}
updateAppearance();
export function tint(color: string) {
  if (!night) return color;
  if (['#faece9', '#fae3d6'].includes(color)) return '#502a31';
  if (['#e9e4fa', '#e7e5f7'].includes(color)) return '#383052';
  if (['#faedd1', '#f6e7c8', '#f4ecda', '#fff1d2'].includes(color)) return '#503f24';
  return '#29443e';
}
