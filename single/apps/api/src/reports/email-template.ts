import { z } from 'zod';

const sans = 'Arial,Helvetica,sans-serif';
const serif = 'Georgia,Times New Roman,serif';

type Layout = {
  name: string;
  description: string;
  background: string;
  paper: string;
  masthead: string;
  darkMasthead: boolean;
  logoAlign: 'left' | 'center';
  rule: string;
  frame: string;
  accent: string;
  heading: string;
  headingFont: string;
  headingAlign: 'left' | 'center';
  buttonRadius: number;
};

const designs = {
  signature: {
    name: 'Hotel Signature',
    description: 'Centered light logo on forest green with a gold rule and warm white body.',
    background: '#f1efe6',
    paper: '#fffdf7',
    masthead: '#133f31',
    darkMasthead: true,
    logoAlign: 'center',
    rule: '3px solid #c2a359',
    frame: 'border:1px solid #dfd9c9',
    accent: '#23543f',
    heading: '#163325',
    headingFont: serif,
    headingAlign: 'left',
    buttonRadius: 6,
  },
  ivory: {
    name: 'Ivory Letter',
    description: 'Full-colour logo on ivory, with a centered serif title and a fine sand rule.',
    background: '#eee7d9',
    paper: '#fffdf8',
    masthead: '#fbf6ed',
    darkMasthead: false,
    logoAlign: 'center',
    rule: '1px solid #d9c8a8',
    frame: 'border:1px solid #e2d7bd',
    accent: '#624529',
    heading: '#352a1b',
    headingFont: serif,
    headingAlign: 'center',
    buttonRadius: 2,
  },
  navy: {
    name: 'Executive Navy',
    description: 'Light logo aligned left on navy, framed by a fine gold border.',
    background: '#e9eef5',
    paper: '#ffffff',
    masthead: '#182b48',
    darkMasthead: true,
    logoAlign: 'left',
    rule: '1px solid #ae8f52',
    frame: 'border:2px solid #ae8f52',
    accent: '#253b5e',
    heading: '#192b46',
    headingFont: sans,
    headingAlign: 'left',
    buttonRadius: 3,
  },
  sage: {
    name: 'Garden Sage',
    description: 'Full-colour logo on soft sage, with a green side border and rounded button.',
    background: '#eaf0e6',
    paper: '#fcfdf9',
    masthead: '#e4eddf',
    darkMasthead: false,
    logoAlign: 'left',
    rule: '1px solid #cbd9c6',
    frame: 'border:1px solid #cbd9c6;border-left:6px solid #52735a',
    accent: '#395b42',
    heading: '#243d2b',
    headingFont: sans,
    headingAlign: 'left',
    buttonRadius: 10,
  },
  heritage: {
    name: 'Heritage Burgundy',
    description: 'Centered light logo on wine burgundy with a warm cream body and serif title.',
    background: '#f2e7e3',
    paper: '#fff9f3',
    masthead: '#602737',
    darkMasthead: true,
    logoAlign: 'center',
    rule: '4px double #d8bc87',
    frame: 'border:1px solid #decdc3',
    accent: '#6c2d3a',
    heading: '#492431',
    headingFont: serif,
    headingAlign: 'center',
    buttonRadius: 2,
  },
  minimal: {
    name: 'Minimal White',
    description: 'Full-colour logo aligned left, with a white body and a charcoal button.',
    background: '#f7f7f7',
    paper: '#ffffff',
    masthead: '#ffffff',
    darkMasthead: false,
    logoAlign: 'left',
    rule: '1px solid #e5e5e5',
    frame: 'border:0',
    accent: '#292c30',
    heading: '#171a1d',
    headingFont: sans,
    headingAlign: 'left',
    buttonRadius: 4,
  },
  coastal: {
    name: 'Coastal Teal',
    description: 'Centered full-colour logo on pale teal, with a teal rule and rounded button.',
    background: '#e7f2f2',
    paper: '#fcffff',
    masthead: '#dceff0',
    darkMasthead: false,
    logoAlign: 'center',
    rule: '3px solid #46818b',
    frame: 'border:1px solid #c6e0e2',
    accent: '#155663',
    heading: '#1a3944',
    headingFont: sans,
    headingAlign: 'center',
    buttonRadius: 16,
  },
} as const satisfies Record<string, Layout>;

export type EmailLogo = { url: string; width: number; height: number };
export type EmailBrand = { name: string; logo?: EmailLogo; lightLogo?: EmailLogo };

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

function masthead(brand: EmailBrand, layout: Layout) {
  const primary = layout.darkMasthead ? brand.lightLogo : brand.logo;
  const alternate = layout.darkMasthead ? brand.logo : brand.lightLogo;
  const logo = primary ?? alternate;
  const url = logo && httpsLink(logo.url);
  const color = layout.darkMasthead ? '#fffdf7' : layout.heading;
  const useContrastPlate = Boolean(url && !primary);
  const plate = layout.darkMasthead ? '#ffffff' : '#173830';
  let identity = escapeHtml(brand.name);

  if (url && logo) {
    const width = Math.max(1, Math.round(Math.min(226, 78 * (logo.width / logo.height))));
    const height = Math.max(1, Math.round(width * (logo.height / logo.width)));
    const logoColor = useContrastPlate ? (layout.darkMasthead ? '#163325' : '#fffdf7') : color;
    const margin = layout.logoAlign === 'center' ? '0 auto' : '0';
    const image = `<img src="${escapeHtml(url)}" alt="${escapeHtml(brand.name)}" width="${width}" height="${height}" referrerpolicy="no-referrer" style="display:block;width:${width}px;max-width:100%;height:auto;border:0;margin:${margin};color:${logoColor}">`;
    // A contrasting plate keeps the sole logo legible if the hotel supplied just one variant.
    identity = useContrastPlate
      ? `<table role="presentation" cellspacing="0" cellpadding="0" align="${layout.logoAlign}"><tr><td bgcolor="${plate}" style="padding:6px 8px">${image}</td></tr></table>`
      : image;
  }
  return `<tr><td align="${layout.logoAlign}" bgcolor="${layout.masthead}"
    style="padding:16px 24px;border-bottom:${layout.rule};color:${color};font-size:18px;font-weight:bold">${identity}</td></tr>`;
}

export function renderEmail(design: EmailDesign, brand: EmailBrand, subject: string, text: string) {
  const layout = designs[design];
  const paragraphs = text.trim().split(/\r?\n(?:[ \t]*\r?\n)+/);
  const preheader = paragraphs.find((part) => part !== paragraphs[0] && !httpsLink(part));
  let primary = true;
  const body = paragraphs
    .map((part) => {
      const href = httpsLink(part.trim());
      if (href && primary) {
        primary = false;
        return `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:22px 0">
          <tr><td bgcolor="${layout.accent}" style="border-radius:${layout.buttonRadius}px;mso-padding-alt:12px 22px">
            <a href="${escapeHtml(href)}" style="display:inline-block;padding:12px 22px;font-weight:bold;color:#ffffff;text-decoration:none">Open secure link</a>
          </td></tr>
        </table>`;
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
      return `<p style="margin:0 0 16px;line-height:1.6">${content}</p>`;
    })
    .join('');
  return `<!doctype html>
<html lang="en"><head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(subject)}</title>
</head><body style="margin:0;background:${layout.background}">
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escapeHtml(preheader?.slice(0, 100) ?? '')}</div>
  <table role="presentation" cellspacing="0" cellpadding="0" width="100%" bgcolor="${layout.background}">
    <tr><td align="center" style="padding:24px 12px">
      <!--[if mso]><table role="presentation" width="600"><tr><td><![endif]-->
      <table role="presentation" cellspacing="0" cellpadding="0" width="100%" bgcolor="${layout.paper}"
        style="max-width:600px;${layout.frame};font-family:${sans};color:#222a26">
        ${masthead(brand, layout)}
        <tr><td style="padding:24px;font-size:16px;overflow-wrap:break-word">
          <h1 style="margin:0 0 22px;font-family:${layout.headingFont};font-size:28px;line-height:1.22;color:${layout.heading};text-align:${layout.headingAlign}">${escapeHtml(subject)}</h1>
          ${body}
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr>
  </table>
</body></html>`;
}
