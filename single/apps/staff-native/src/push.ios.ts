// The iOS pilot retains on-device alerts. Android uses the native Firebase service.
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
  return null;
}
export function enable(on: boolean) {
  if (!on) void N.dismissAllNotificationsAsync().catch(() => {});
}
export function local(event: string, outletId: string, title: string, body: string) {
  return N.scheduleNotificationAsync({
    content: { title, body, sound: 'default', data: { event, outletId } },
    trigger: null,
  });
}
export function onToken() {
  return { remove() {} };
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
