import { readFileSync } from 'node:fs';
import { tokenHash } from '../reports/report-mail.js';
import type { Draft } from './calendar.js';
const asset = (name: string) =>
  readFileSync(new URL('../../assets/greetings/' + name, import.meta.url));
export const christmas = JSON.parse(asset('christmas.json').toString()) as Pick<
  Draft,
  'subject' | 'heading' | 'p0' | 'p1' | 'p2' | 'note' | 'p3'
>;
const escape = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\n', '<br>');
export type Brand = {
  name: string;
  logo: Buffer;
  light: Buffer;
  website: string;
  preferences?: string;
};
export function compose(
  d: Draft,
  brand: Brand,
  first = 'Ada',
  year = +d.localDate.slice(0, 4),
  years = 1,
  contactToken?: string,
) {
  const ns: Record<string, string> = {
    first_name: first,
    hotel_name: brand.name,
    current_year: String(year),
    next_year: String(year + 1),
    years_of_service: String(years),
  };
  const fill = (v: string) =>
    v.replace(/{{(\w+)}}/g, (all, key) => (Object.hasOwn(ns, key) ? ns[key] : all));
  const image = d.design
    ? ['', 'star.jpg', 'banner2.jpg', 'banner3.jpg', 'banner4.jpg', 'banner5.jpg'][d.design]
    : '';
  const light = [2, 5].includes(d.design);
  const attachments = [
    {
      cid: (light ? 'ivory' : 'logo') + '.png@ternopildew.com',
      content: light ? brand.light : brand.logo,
      contentType: 'image/png',
    },
  ];
  if (image)
    attachments.push({
      cid: image + '@ternopildew.com',
      content: asset(image),
      contentType: 'image/jpeg',
    });
  let shell = asset((d.design || 1) + '.html').toString();
  if (!image) shell = shell.replace(/<tr><td bgcolor="#00331e">.*?<\/tr>/, '');
  const values: Record<string, string> = {
    subject: d.subject,
    heading: d.heading,
    p0: d.p0,
    p1: d.p1,
    p2: d.p2,
    note: d.note,
    p3: d.p3,
  };
  if (!d.note)
    shell = shell.replace(
      /<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td bgcolor="#f5efde".*?<\/table>/,
      '',
    );
  shell = shell
    .replaceAll('Ternopil Dew Hotel &amp; Suite', '{{brand}}')
    .replaceAll('www.ternopildew.com', '{{site}}');
  const html = shell.replace(/{{(\w+)}}/g, (_, key) =>
    escape(key === 'site' ? brand.website : key === 'brand' ? brand.name : fill(values[key])),
  );
  const text = [
    d.heading,
    d.p0,
    d.p1,
    d.p2,
    d.note,
    d.p3,
    'With heartfelt thanks,',
    'Management',
    brand.name,
    brand.website,
  ]
    .filter(Boolean)
    .map(fill)
    .join('\n\n');
  if (d.audienceType && d.audienceType !== 'staff') {
    const link = contactToken ? brand.preferences + '.' + contactToken : '';
    const footer = link
      ? '<a style="color:#104831" href="' + escape(link) + '">Unsubscribe from hotel greetings</a>'
      : 'Unsubscribe from hotel greetings (sample)';
    const block =
      '<div style="background:#fff;color:#104831;text-align:center;padding:18px;font:14px Arial">' +
      footer +
      '</div>';
    return {
      subject: fill(d.subject),
      html: html.includes('</body>') ? html.replace('</body>', block + '</body>') : html + block,
      text: text + '\n\nUnsubscribe from hotel greetings ' + (link || '(sample)'),
      attachments,
    };
  }
  return { subject: fill(d.subject), html, text, attachments };
}
export function preview(mail: ReturnType<typeof compose>) {
  return mail.attachments.reduce(
    (html, a) =>
      html.replace(
        'src="cid:' + a.cid + '"',
        'src="data:' + a.contentType + ';base64,' + a.content.toString('base64') + '"',
      ),
    mail.html,
  );
}
export function fingerprint(
  mail: ReturnType<typeof compose>,
  revision: number,
  reviewer: string,
  preferences?: string,
) {
  return tokenHash(
    JSON.stringify([
      mail.subject,
      mail.text,
      mail.html,
      mail.attachments.map((a) => tokenHash(a.content.toString('base64'))),
      revision,
      reviewer,
      ...(preferences ? [preferences] : []),
    ]),
  );
}
