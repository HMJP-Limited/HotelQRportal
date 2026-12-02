import { BadRequestException } from '@nestjs/common';
import {
  NOTIFICATION_EVENTS,
  type NotificationEvent,
  type NotificationChannel,
  type NotificationLocale,
  type NotificationTemplateView,
} from '@hotelqr/contracts';
const messages: Record<NotificationLocale, Record<string, [string, string]>> = {
  en: {
    'order.accepted': [
      'Order confirmed',
      'Order {{order_number}} confirmed. Estimated time {{eta_minutes}} minutes.',
    ],
    'order.cancelled': [
      'Order cancelled',
      'Order {{order_number}} has been cancelled. Please contact the hotel if you need help.',
    ],
    'order.ready': ['Your order is ready', 'Order {{order_number}} is ready for delivery.'],
    'runner.at_door': [
      'Your order is on the way',
      'Order {{order_number}} is on the way. Your runner is approaching.',
    ],
    'order.delivered': [
      'Order delivered',
      'Order {{order_number}} delivered. Thank you. You can add a tip from your order tracker.',
    ],
    'delivery.missing': [
      'Order adjustment',
      'A missing item in order {{order_number}} was removed and its related charge is being refunded.',
    ],
    'delivery.substituted': [
      'Item substituted',
      'Your runner recorded an agreed replacement for order {{order_number}}.',
    ],
    'report.ready': [
      '{{report_title}} · {{period}}',
      '{{report_title}}\nPeriod: {{period}}\n{{quality}} · Version {{version}}\n\nYour report is available in HotelQR. Sign in to view and download it:\n{{report_url}}\n\nAccess is checked each time you open the report.',
    ],
  },
  pcm: {
    'order.accepted': [
      'Dem don confirm your order',
      'Dem don confirm order {{order_number}}. E fit take {{eta_minutes}} minutes.',
    ],
    'order.cancelled': [
      'Dem cancel your order',
      'Dem don cancel order {{order_number}}. Contact the hotel if you need help.',
    ],
    'order.ready': ['Your order don ready', 'Order {{order_number}} don ready for delivery.'],
    'runner.at_door': [
      'Your order dey come',
      'Order {{order_number}} dey come. Your runner don near.',
    ],
    'order.delivered': [
      'Dem don deliver your order',
      'Dem don deliver order {{order_number}}. Thank you. You fit add tip for your order page.',
    ],
    'delivery.missing': [
      'Order adjustment',
      'Dem remove missing item for order {{order_number}} and dem dey refund the charge.',
    ],
    'delivery.substituted': [
      'Item replacement',
      'Your runner don record the replacement wey una agree for order {{order_number}}.',
    ],
    'report.ready': [
      '{{report_title}} · {{period}}',
      '{{report_title}}\nPeriod: {{period}}\n{{quality}} · Version {{version}}\n\nYour report don ready. Sign in to open am:\n{{report_url}}',
    ],
  },
  fr: {
    'order.accepted': [
      'Commande confirmée',
      'Commande {{order_number}} confirmée. Délai estimé : {{eta_minutes}} minutes.',
    ],
    'order.cancelled': [
      'Commande annulée',
      'La commande {{order_number}} a été annulée. Contactez l’hôtel pour toute assistance.',
    ],
    'order.ready': [
      'Votre commande est prête',
      'La commande {{order_number}} est prête pour la livraison.',
    ],
    'runner.at_door': [
      'Votre commande arrive',
      'La commande {{order_number}} est en route. Votre serveur approche.',
    ],
    'order.delivered': [
      'Commande livrée',
      'La commande {{order_number}} a été livrée. Merci. Vous pouvez laisser un pourboire depuis le suivi de commande.',
    ],
    'delivery.missing': [
      'Ajustement de commande',
      'Un article manquant de la commande {{order_number}} a été retiré et son montant est en cours de remboursement.',
    ],
    'delivery.substituted': [
      'Article remplacé',
      'Votre serveur a enregistré le remplacement convenu pour la commande {{order_number}}.',
    ],
    'report.ready': [
      '{{report_title}} · {{period}}',
      '{{report_title}}\nPériode : {{period}}\n{{quality}} · Version {{version}}\n\nVotre rapport est disponible. Connectez-vous pour le consulter :\n{{report_url}}',
    ],
  },
};
export function notificationLocale(value: string | undefined): NotificationLocale {
  return value?.startsWith('fr') ? 'fr' : value?.startsWith('pcm') ? 'pcm' : 'en';
}
export function defaultNotificationTemplate(
  event: NotificationEvent,
  channel: NotificationChannel,
  locale: NotificationLocale,
): NotificationTemplateView {
  const pair = messages[locale][event]!;
  return {
    event,
    channel,
    locale,
    subject: channel === 'sms' ? '' : pair[0],
    body: pair[1],
    revision: 0,
    custom: false,
    updatedAt: null,
  };
}
export function validateNotificationTemplate(input: {
  event: NotificationEvent;
  channel: NotificationChannel;
  subject: string;
  body: string;
}) {
  const event = NOTIFICATION_EVENTS.find((e) => e.id === input.event)!;
  if (!(event.channels as readonly string[]).includes(input.channel))
    throw new BadRequestException('This event does not support that channel');
  if (input.channel !== 'sms' && !input.subject.trim())
    throw new BadRequestException('A subject or push title is required');
  if (input.channel === 'sms' && input.body.length > 480)
    throw new BadRequestException(
      'SMS templates must be at most 480 characters before variable substitution',
    );
  if (input.channel === 'push' && (input.body.length > 240 || input.subject.length > 100))
    throw new BadRequestException(
      'Push templates allow a 100-character title and 240-character body',
    );
  const allowed = new Set<string>(event.variables);
  for (const text of [input.subject, input.body]) {
    const tokens = [...text.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g)];
    const rest = text.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, '');
    if (rest.includes('{{') || rest.includes('}}'))
      throw new BadRequestException('Use complete variables such as {{hotel_name}}');
    for (const match of tokens)
      if (!allowed.has(match[1]!))
        throw new BadRequestException('Unsupported template variable: ' + match[1]);
  }
}
export function renderNotificationTemplate(
  template: { subject: string; body: string },
  variables: Record<string, string>,
  channel: NotificationChannel,
) {
  const render = (value: string) =>
    value.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_match, key: string) => {
      if (!Object.hasOwn(variables, key))
        throw new BadRequestException('A template variable is unavailable');
      return Array.from(variables[key]!, (character) =>
        character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127 ? ' ' : character,
      )
        .join('')
        .slice(0, key.endsWith('_url') ? 2048 : 160);
    });
  const subject = render(template.subject).replace(/[\r\n]/g, ' '),
    body = render(template.body);
  if (
    subject.length > 200 ||
    body.length > (channel === 'sms' ? 1200 : channel === 'push' ? 1000 : 10000)
  )
    throw new BadRequestException('Rendered notification exceeds the channel limit');
  return { subject, body };
}
