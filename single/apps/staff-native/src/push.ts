import { translate } from './i18n';
import { DeviceEventEmitter, NativeModules, PermissionsAndroid, Platform } from 'react-native';

export type OpenAlert = { event: string; outletId: string; time: number };
const native = NativeModules.StaffPush;
export async function permission(request = false) {
  if (request && Number(Platform.Version) >= 33)
    await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  return (await native.permitted()) as boolean;
}
export async function token(): Promise<string | null> {
  return native.token();
}
export function enable(on: boolean) {
  native.enable(on);
}
export function local(kind: string, id: string, title: string, message: string) {
  native.local(kind, id, translate(title), translate(message));
}
export function onToken(fn: () => void) {
  return DeviceEventEmitter.addListener('staffTokenChanged', fn);
}
export function onAlert(fn: () => void) {
  return DeviceEventEmitter.addListener('staffAlert', fn);
}
export function onOpen(fn: () => void) {
  return DeviceEventEmitter.addListener('staffOpened', fn);
}
export async function takeOpen(): Promise<OpenAlert | null> {
  return native.takeOpen();
}
