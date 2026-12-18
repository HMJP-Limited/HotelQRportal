import * as Store from 'expo-secure-store';
import { Appearance } from 'react-native';
const pref = Store.getItem('staff.theme') ?? 'heritage';
export const theme =
  pref === 'auto' ? (Appearance.getColorScheme() === 'dark' ? 'night' : 'heritage') : pref;
export const night = theme === 'night';
export const primary = night ? '#28634f' : theme === 'ocean' ? '#21559a' : '#2d624f';
export const surface = night ? '#1a2c31' : theme === 'ocean' ? '#ffffff' : '#fffdf8';
export function tint(color: string) {
  if (!night) return color;
  if (['#faece9', '#fae3d6'].includes(color)) return '#502a31';
  if (['#e9e4fa', '#e7e5f7'].includes(color)) return '#383052';
  if (['#faedd1', '#f6e7c8', '#f4ecda', '#fff1d2'].includes(color)) return '#503f24';
  return '#29443e';
}
