import { NativeModules, Platform } from 'react-native';
import * as Store from 'expo-secure-store';
import { volumePercent } from './release';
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
  '21 Lobby gong',
  '22 Door chime',
  '23 Woodblocks',
  '24 Mantel clock',
  '25 Porcelain',
  '26 Dew drops',
  '27 Soft marimba',
  '28 Moonlight',
  '29 Bamboo flute',
  '30 Harp glissando',
  '31 Crystal suite',
  '32 Velvet keys',
  '33 Silver ripple',
  '34 Grand entrance',
  '35 Aurora',
  '36 Double pulse',
  '37 High priority',
  '38 Kitchen call',
  '39 Bright fanfare',
  '40 Rapid page',
];
export const toneGroups = [
  { group: 'Classic', from: 0, to: 6 },
  { group: 'Loud', from: 6, to: 20 },
  { group: 'Traditional bells', from: 20, to: 25 },
  { group: 'Soft instruments', from: 25, to: 30 },
  { group: 'Premium chimes', from: 30, to: 35 },
  { group: 'Priority alerts', from: 35, to: 40 },
];

export const soundVolume = (id: string) => volumePercent(Store.getItem('sound.volume.' + id));
export const toneFor = (id: string, event = 'placed') =>
  Store.getItem('tone.' + id + (event === 'placed' ? '' : '.' + event)) ??
  Store.getItem('tone.' + id) ??
  '';
export function playTone(tone: string, user: string) {
  if (Platform.OS !== 'android' || !tones.includes(tone)) return false;
  NativeModules.HotelPrinter.playTone(tones.indexOf(tone) + 1, soundVolume(user) / 100);
  return true;
}
