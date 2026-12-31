import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const printStyles = [
  read('apps/staff/src/features/management/product-print-style.ts').split('`')[1],
  read('packages/report-ui/src/commission.tsx').match(/style\.textContent\s*=\s*'([^']+)'/)[1],
];
const browser = await chromium.launch();
try {
  for (const site of ['STAFF', 'SUPERADMIN']) {
    const styles =
      site === 'STAFF'
        ? [
            ...printStyles,
            read('apps/staff/attendance/index.html').split('<style>')[1].split('</style>')[0],
          ]
        : printStyles;
    const hashes = styles.map(
      (text) => "'sha256-" + createHash('sha256').update(text).digest('base64') + "'",
    );
    const policy = read('Caddyfile')
      .split('{$' + site + '_SITE_ADDRESS')[1]
      .match(/Content-Security-Policy "([^"]+)"/)[1];
    assert(!policy.includes('unsafe-inline'));
    for (const directive of [
      "script-src 'self'",
      "form-action 'self'",
      "style-src 'self' " + hashes.join(' '),
    ])
      assert(policy.split('; ').includes(directive));
    const page = await browser.newPage();
    await page.route('**/*', (route) =>
      route.fulfill({
        contentType: 'text/html',
        headers: { 'Content-Security-Policy': policy },
        body: '<!doctype html><title>Portal print check</title>',
      }),
    );
    await page.goto('https://portal.invalid/');
    const results = await page.evaluate(async (styles) => {
      const win = window.open('about:blank');
      const doc = win.document;
      const violations = [];
      doc.addEventListener('securitypolicyviolation', (e) => violations.push(e.effectiveDirective));
      for (const text of styles) {
        const style = doc.createElement('style');
        style.textContent = text;
        doc.head.append(style);
        if (!style.sheet?.cssRules.length) throw Error('Print stylesheet blocked');
      }
      for (const [tag, text] of [
        ['style', 'body{color:red}'],
        ['script', 'window.unapproved=true'],
      ]) {
        const node = doc.createElement(tag);
        node.textContent = text;
        doc.head.append(node);
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
      win.close();
      return violations.sort();
    }, styles);
    assert.deepEqual(results, ['script-src-elem', 'style-src-elem']);
    console.log(site, 'approved styles accepted, other inline blocks rejected');
    await page.close();
  }
} finally {
  await browser.close();
}
