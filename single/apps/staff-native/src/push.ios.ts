import { translate } from './i18n';
// Native APNs tokens go directly to the hotel API.
import * as N from 'expo-notifications';
N.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});
export async function permission(request = false) {
  return (await (request ? N.requestPermissionsAsync() : N.getPermissionsAsync())).granted;
}
export async function token() {
  const data = String((await N.getDevicePushTokenAsync()).data);
  return /^[a-f0-9]{64}$/i.test(data) ? data : null;
}
export function enable(on: boolean) {
  if (!on) void N.dismissAllNotificationsAsync().catch(() => {});
}
export function local(event: string, outletId: string, title: string, body: string) {
  return N.scheduleNotificationAsync({
    content: {
      title: translate(title),
      body: translate(body),
      sound: 'default',
      data: { event, outletId },
    },
    trigger: null,
  });
}
export function onToken(fn: () => void) {
  return N.addPushTokenListener(fn);
}
export function onAlert(fn: () => void) {
  return N.addNotificationReceivedListener(fn);
}
export function onOpen(fn: () => void) {
  return N.addNotificationResponseReceivedListener(fn);
}
export async function takeOpen() {
  const last = N.getLastNotificationResponse();
  if (!last) return null;
  N.clearLastNotificationResponse();
  return { ...last.notification.request.content.data, time: last.notification.date };
}
