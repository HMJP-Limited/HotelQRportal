import { Alert as OSAlert } from 'react-native';
import { translate } from './i18n';
export const Alert = {
  alert: (...args: Parameters<typeof OSAlert.alert>) => {
    const [title, message, buttons, options] = args;
    return OSAlert.alert(
      translate(title),
      message && translate(message),
      buttons?.map((b) => ({ ...b, text: b.text && translate(b.text) })),
      options,
    );
  },
};
