import { describe, expect, it } from 'vitest';
import { emailDesigns, renderEmail, staffWelcome } from './email-template.js';

describe('email designs', () => {
  it('renders seven distinct styles with the same wording and secure link', () => {
    const draft = staffWelcome('Example Hotel', 'Alex Bell', 'https://staff.example.test/login');
    const rendered = emailDesigns.map(({ id, accent }) => {
      const html = renderEmail(id, 'Example Hotel', draft.subject, draft.text);
      expect(html).toContain(accent);
      expect(html).toContain('Hello Alex Bell,');
      expect(html).toContain('href="https://staff.example.test/login"');
      return html;
    });
    expect(new Set(rendered).size).toBe(7);
  });

  it('escapes all message text and preserves the entire original one-time URL', () => {
    const token = 'https://staff.example.test/activate?a=one&b=two#token=fixture';
    const html = renderEmail(
      'signature',
      '<img src=x>',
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
