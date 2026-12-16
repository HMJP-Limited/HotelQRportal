import { Vibration } from 'react-native';
import * as Store from 'expo-secure-store';
export function feedback(user: string, failed = false) {
  if (Store.getItem('feedback.' + user) !== 'off') Vibration.vibrate(failed ? [0, 45, 65, 45] : 25);
}
