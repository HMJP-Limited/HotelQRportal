import { z } from 'zod';

const designs = {
  signature: {
    name: 'Hotel Signature',
    description: 'Forest-green banner and a warm white message.',
    background: '#f3f1e8',
    accent: '#23543f',
    heading: '#163325',
    style: 'banner',
  },
  ivory: {
    name: 'Ivory Letter',
    description: 'Warm ivory and a centered serif heading.',
    background: '#f2ecdd',
    accent: '#624529',
    heading: '#352a1b',
    style: 'letter',
  },
  navy: {
    name: 'Executive Navy',
    description: 'A navy masthead with a fine gold frame.',
    background: '#eef2f8',
    accent: '#253b5e',
    heading: '#192b46',
    style: 'frame',
  },
  sage: {
    name: 'Garden Sage',
    description: 'Soft sage surround and a clean side accent.',
    background: '#edf1e8',
    accent: '#395b42',
    heading: '#243d2b',
    style: 'stripe',
  },
  heritage: {
    name: 'Heritage Burgundy',
    description: 'Burgundy banner, cream background and serif headings.',
    background: '#f6eee9',
    accent: '#6c2d3a',
    heading: '#492431',
    style: 'heritage',
  },
  minimal: {
    name: 'Minimal White',
    description: 'Open white layout with a black action button.',
    background: '#ffffff',
    accent: '#292c30',
    heading: '#171a1d',
    style: 'open',
  },
  coastal: {
    name: 'Coastal Teal',
    description: 'Pale blue surround and a centered teal masthead.',
    background: '#eaf3f3',
    accent: '#155663',
    heading: '#1a3944',
    style: 'masthead',
  },
} as const;

export const EmailDesignSchema = z.enum([
  'signature',
  'ivory',
  'navy',
  'sage',
  'heritage',
  'minimal',
  'coastal',
]);
export type EmailDesign = z.infer<typeof EmailDesignSchema>;
export const emailDesigns = EmailDesignSchema.options.map((id) => ({
  id,
  name: designs[id].name,
  description: designs[id].description,
  accent: designs[id].accent,
  background: designs[id].background,
}));
export const defaultEmailDesign: EmailDesign = 'signature';

// Increment for copy changes so a prior approval cannot activate revised wording.
export const staffWelcomeVersion = 1;
export function staffWelcome(hotel: string, name: string, staffUrl: string) {
  return {
    subject: `Welcome to the team at ${hotel}`,
    text: [
      `Hello ${name},`,
      `Welcome to ${hotel}. Your staff account is active and you can now sign in to the Staff Portal.`,
      'Use the portal to do your assigned work and review your account security. If your role requires an authenticator, follow the sign-in prompts to set it up.',
      staffUrl,
      'If your administrator issues you a staff badge, you’ll receive a separate email with a link to download it. Keep your badge, PIN and password private.',
      'For help with access or your assigned duties, contact your supervisor or hotel administrator.',
      `Thank you,\n${hotel}`,
    ].join('\n\n'),
  };
}

export function staffBadgeNotice(hotel: string, name: string, staffUrl: string) {
  return {
    subject: `Your staff badge for ${hotel} is ready`,
    text: [
      `Hello ${name},`,
      `Your staff badge for ${hotel} is ready. Sign in to the Staff Portal and download it from My staff cards.`,
      staffUrl,
      'The badge includes a QR code and a barcode. Use either code with your private six-digit badge PIN. Keep the badge private and contact your administrator if you need a replacement.',
    ].join('\n\n'),
  };
}

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character]!,
  );

function httpsLink(value: string) {
  if (!/^https:\/\/[^\s]+$/i.test(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password ? null : url.href;
  } catch {
    return null;
  }
}

export function renderEmail(design: EmailDesign, hotel: string, subject: string, text: string) {
  const layout = designs[design];
  const bodyFont = 'Arial,Helvetica,sans-serif';
  const headingFont =
    layout.style === 'letter' || layout.style === 'heritage' ? 'Georgia,serif' : bodyFont;
  const banner = layout.style === 'banner' || layout.style === 'heritage';
  const centered = layout.style === 'letter' || layout.style === 'masthead';
  const paragraphs = text.trim().split(/\r?\n(?:[ \t]*\r?\n)+/);
  const preheader = paragraphs.find((part) => part !== paragraphs[0] && !httpsLink(part));
  let primary = true;
  const body = paragraphs
    .map((part) => {
      const href = httpsLink(part.trim());
      if (href && primary) {
        primary = false;
        return `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:22px 0"><tr><td bgcolor="${layout.accent}" style="border-radius:6px;mso-padding-alt:12px 22px"><a href="${escapeHtml(href)}" style="display:inline-block;padding:12px 22px;font-weight:bold;color:#ffffff;text-decoration:none">Open secure link</a></td></tr></table>`;
      }
      const content = part
        .split(/\r?\n/)
        .map((line) => {
          const url = httpsLink(line.trim());
          return url
            ? `<a href="${escapeHtml(url)}" style="color:${layout.accent};overflow-wrap:anywhere;word-break:break-all">${escapeHtml(line)}</a>`
            : escapeHtml(line);
        })
        .join('<br>');
      return `<p style="margin:0 0 16px;line-height:1.55">${content}</p>`;
    })
    .join('');
  const border =
    layout.style === 'frame'
      ? 'border:2px solid #a88947;'
      : layout.style === 'stripe'
        ? `border-left:6px solid ${layout.accent};`
        : layout.style === 'open'
          ? ''
          : 'border:1px solid #d5dcd6;';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head><body style="margin:0;background:${layout.background}"><div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escapeHtml(preheader?.slice(0, 100) ?? '')}</div><table role="presentation" cellspacing="0" cellpadding="0" width="100%" bgcolor="${layout.background}"><tr><td align="center" style="padding:24px 12px"><!--[if mso]><table role="presentation" width="600"><tr><td><![endif]--><table role="presentation" cellspacing="0" cellpadding="0" width="100%" bgcolor="#ffffff" style="max-width:600px;${border}font-family:${bodyFont};color:#222a26"><tr><td align="${centered ? 'center' : 'left'}" bgcolor="${banner ? layout.accent : '#ffffff'}" style="padding:20px 24px;color:${banner ? '#ffffff' : layout.accent};font-family:${headingFont};font-size:18px;font-weight:bold">${escapeHtml(hotel)}</td></tr><tr><td style="padding:24px;font-size:16px"><h1 style="margin:0 0 22px;font-family:${headingFont};font-size:27px;line-height:1.22;color:${layout.heading};${centered ? 'text-align:center;' : ''}">${escapeHtml(subject)}</h1>${body}</td></tr></table><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>`;
}
