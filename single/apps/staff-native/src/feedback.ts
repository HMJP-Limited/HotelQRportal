import { Vibration } from 'react-native';
import * as Store from 'expo-secure-store';
export function feedback(user: string, failed = false, event?: string) {
  if (Store.getItem('feedback.' + user) === 'off') return;
  const pattern = event ? Store.getItem('vibration.' + user + '.' + event) : null;
  if (pattern === 'silent') return;
  Vibration.vibrate(
    pattern === 'double' || failed ? [0, 45, 65, 45] : pattern === 'long' ? 160 : 25,
  );
}
