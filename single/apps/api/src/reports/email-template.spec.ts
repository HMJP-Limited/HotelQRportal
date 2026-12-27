import { describe, expect, it } from 'vitest';
import { emailDesigns, renderEmail, staffWelcome } from './email-template.js';

const brand = {
  name: 'Example Hotel',
  logo: { url: 'https://hotel.example.test/logo.png', width: 3000, height: 1026 },
  lightLogo: { url: 'https://hotel.example.test/logo-light.png', width: 3000, height: 1026 },
};
const darkMastheads = ['signature', 'navy', 'heritage'];

describe('email designs', () => {
  it('renders seven distinct styles with the same wording and secure link', () => {
    const draft = staffWelcome('Example Hotel', 'Alex Bell', 'https://staff.example.test/login');
    const rendered = emailDesigns.map(({ id, accent }) => {
      const html = renderEmail(id, brand, draft.subject, draft.text);
      const logo = darkMastheads.includes(id) ? brand.lightLogo : brand.logo;
      expect(html).toContain(accent);
      expect(html).toContain(`<img src="${logo.url}" alt="Example Hotel" width="226" height="77"`);
      expect(html.match(/<img /g)).toHaveLength(1);
      expect(html).not.toContain('>Example Hotel</td>');
      expect(html).toContain('Hello Alex Bell,');
      expect(html).toContain('href="https://staff.example.test/login"');
      return html;
    });
    expect(new Set(rendered).size).toBe(7);
  });

  it('keeps a single available logo visible on a contrasting plate', () => {
    const { name, logo } = brand;
    const html = renderEmail('navy', { name, logo }, 'Staff notice', 'Hello staff');
    expect(html).toContain(`<td bgcolor="#ffffff" style="padding:6px 8px"><img src="${logo.url}"`);
    expect(html).not.toContain(brand.lightLogo.url);
  });

  it('escapes all message text and preserves the entire original one-time URL', () => {
    const token = 'https://staff.example.test/activate?a=one&b=two#token=fixture';
    const html = renderEmail(
      'signature',
      { name: '<img src=x>' },
      'Review <script>',
      ['Hello <svg onload="alert(1)">', token, 'javascript:alert(1)'].join('\n\n'),
    );
    expect(html).toContain(
      'href="https://staff.example.test/activate?a=one&amp;b=two#token=fixture"',
    );
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<svg');
    expect(html).not.toContain('href="javascript:');
  });
});
