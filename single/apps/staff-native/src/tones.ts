import { NativeModules, Platform } from 'react-native';
import * as Store from 'expo-secure-store';
export const tones = [
  '01 Bright pair',
  '02 Service bell',
  '03 Warm pair',
  '04 Single ding',
  '05 Cascade',
  '06 Glass tap',
  '07 Triple call',
  '08 Kitchen relay',
  '09 Counter bell',
  '10 High register',
  '11 Table page',
  '12 Double knock',
  '13 Rising beacon',
  '14 Fast trill',
  '15 Brass chord',
  '16 Descending call',
  '17 Long page',
  '18 Syncopation',
  '19 Lift chime',
  '20 Shift call',
];
export const toneFor = (id: string, event = 'placed') =>
  Store.getItem('tone.' + id + (event === 'placed' ? '' : '.' + event)) ??
  Store.getItem('tone.' + id) ??
  '';
export function playTone(tone: string) {
  if (Platform.OS !== 'android' || !tones.includes(tone)) return false;
  NativeModules.HotelPrinter.playTone(tones.indexOf(tone) + 1);
  return true;
}
