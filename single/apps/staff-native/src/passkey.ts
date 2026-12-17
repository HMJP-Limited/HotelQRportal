import { Platform, NativeModules } from 'react-native';
import { send, type Client } from './client';
export function nativeKeys(features: any) {
  return (
    features?.passkeyEnabled &&
    features.androidPasskeys &&
    Platform.OS === 'android' &&
    Number(Platform.Version) >= 34 &&
    !!NativeModules.StaffCredentials
  );
}
export async function ceremony(client?: Client) {
  const call = (path: string, data: object) =>
    client ? client.api(path, data) : send(path, '', data);
  const path = '/auth/passkeys/' + (client ? 'registration' : 'authentication');
  const { options, challengeId } = await call(path + '/options', {});
  const result = await NativeModules.StaffCredentials.ceremony(!!client, JSON.stringify(options));
  return call(path + '/verify', {
    challengeId,
    response: JSON.parse(result),
    ...(client ? { name: 'HotelQR Android' } : {}),
  });
}
