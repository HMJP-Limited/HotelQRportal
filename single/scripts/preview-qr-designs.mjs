import assert from 'node:assert/strict';
import console from 'node:console';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { URL } from 'node:url';
import { chromium } from '@playwright/test';

const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const QRCode = require('qrcode');
const { PDFDocument } = require('pdf-lib');
const { values } = parseArgs({
  options: { manifest: { type: 'string' }, output: { type: 'string' } },
});
assert(values.manifest && values.output, '--manifest and --output are required');
const output = resolve(values.output);
await mkdir(output, { recursive: true });
const manifest = JSON.parse(await readFile(resolve(values.manifest)));
const assets = new URL('../apps/api/assets/qr/', import.meta.url);
const logo = await readFile(new URL('ternopil-dew-logo.svg', assets), 'utf8');
const lightLogo = await readFile(new URL('ternopil-dew-logo-light.svg', assets), 'utf8');
let fonts = '';
for (const [family, file] of [
  ['Cormorant Garamond', 'cormorant-garamond'],
  ['Inter', 'inter'],
]) {
  for (const weight of [400, 500]) {
    const font = await readFile(new URL(`${file}-${weight}.ttf`, assets));
    fonts += `@font-face{font-family:'${family}';font-weight:${weight};src:url(data:font/ttf;base64,${font.toString('base64')}) format('truetype')}\n`;
  }
}
const options = [
  {
    id: '01-signature-evergreen',
    name: 'Signature Evergreen',
    description: 'Forest green · ivory · brass',
    note: 'Closest match to the hotel website',
    style: 'signature',
  },
  {
    id: '02-ivory-editorial',
    name: 'Ivory Editorial',
    description: 'Warm ivory · expressive serif · open space',
    note: 'Light, refined and understated',
    style: 'editorial',
  },
  {
    id: '03-midnight-brass',
    name: 'Midnight Brass',
    description: 'Midnight green · brass arch · symmetry',
    note: 'A more formal lounge treatment',
    style: 'midnight',
  },
  {
    id: '04-sage-retreat',
    name: 'Sage Retreat',
    description: 'Soft sage · botanical linework · deep green',
    note: 'Relaxed and welcoming',
    style: 'sage',
  },
  {
    id: '05-poolside-azure',
    name: 'Poolside Azure',
    description: 'Deep teal · sea blue · soft wave',
    note: 'Fresh colour for pool and dining areas',
    style: 'azure',
  },
];
const samples = [
  {
    key: 'room',
    group: manifest.groups.find((g) => g.name === 'Rooms'),
    label: 'Room 001',
    eyebrow: 'IN-ROOM DINING',
    action: 'Scan to view the menu & order',
    context: 'Delivered to your room',
  },
  {
    key: 'table',
    group: manifest.groups.find((g) => g.name === 'Restaurant'),
    label: 'Table 1',
    eyebrow: 'RESTAURANT',
    action: 'Scan to view the menu & order',
    context: 'Enjoy dining at your table',
  },
];
const escape = (value) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const css = `${fonts}
*{box-sizing:border-box}body{margin:0;font-family:Inter,sans-serif;background:#e8e4db;color:#13201e;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.card{width:420px;height:592px;position:relative;overflow:hidden;background:#f3efe6;color:#0b342f;isolation:isolate}
.logo{position:absolute;top:27px;left:94px;width:232px;height:80px}.logo svg{width:100%;height:100%}
.eyebrow{position:absolute;top:122px;left:28px;right:28px;text-align:center;font-size:10px;font-weight:500;letter-spacing:2.4px;line-height:1.3}
.headline{position:absolute;top:148px;left:24px;right:24px;text-align:center;font:400 38px/1.02 'Cormorant Garamond',Georgia,serif;letter-spacing:-.7px;margin:0}
.action{position:absolute;top:231px;left:20px;right:20px;text-align:center;font-size:10px;line-height:1.5;margin:0}
.qr{position:absolute;top:263px;left:103px;width:214px;height:214px;background:white;border-radius:2px}.qr svg{display:block;width:100%;height:100%}
.location{position:absolute;top:492px;left:28px;right:28px;text-align:center;font-size:12px;font-weight:500;letter-spacing:2px;text-transform:uppercase}
.context{position:absolute;top:517px;left:20px;right:20px;font-size:9px;line-height:1.5;text-align:center}
.site{position:absolute;bottom:27px;left:20px;right:20px;text-align:center;font-size:9px;letter-spacing:.9px}
.rule{position:absolute;left:32px;right:32px;height:1px;background:currentColor;opacity:.3}
.signature{background:#0b342f;color:#f3efe6}.signature:before{content:'';position:absolute;inset:15px;border:1px solid #b99255;opacity:.8}.signature .eyebrow,.signature .location{color:#dbbb84}.signature .headline{font-size:40px}.signature .site{color:#c5d0c5}.signature .rule{top:546px;background:#b99255;left:126px;right:126px}
.editorial .logo{left:27px;top:26px;width:219px;height:75px}.editorial .eyebrow{top:130px;left:33px;text-align:left;color:#69736b;font-size:10px;letter-spacing:2px}.editorial .headline{top:161px;left:31px;right:22px;text-align:left;font-size:49px;line-height:.99}.editorial .action{top:275px;left:33px;text-align:left;font-size:10px}.editorial .qr{top:311px;left:24px;width:222px;height:222px}.editorial .location{top:338px;left:263px;right:20px;text-align:left;font-size:12px;letter-spacing:1px;line-height:1.7}.editorial .context{top:385px;left:263px;right:25px;text-align:left;font-size:10px;line-height:1.8}.editorial .site{text-align:left;left:33px;bottom:27px;font-size:9px}.editorial .rule{top:114px;left:33px;right:33px;color:#b99255;opacity:.7}.editorial .side-rule{position:absolute;top:319px;left:252px;height:200px;width:1px;background:#c5c8bc}
.midnight{background:#101f1d;color:#f4eee1}.midnight .logo{top:24px}.midnight .eyebrow{top:128px;color:#d9b778}.midnight .headline{top:156px;font-size:37px}.midnight .action{top:239px;font-size:10px}.midnight .qr{top:279px;left:109px;width:202px;height:202px}.midnight .location{top:500px;color:#e0c593}.midnight .context{top:524px;color:#cbd1c8}.midnight .site{bottom:24px;color:#cbd1c8}.arch{position:absolute;top:116px;left:43px;width:334px;height:418px;border:1px solid #8f774c;border-radius:174px 174px 0 0;z-index:-1}.arch:after{content:'';position:absolute;inset:7px;border:1px solid #8f774c;border-radius:168px 168px 0 0;opacity:.38}.midnight .headline,.midnight .action,.midnight .location,.midnight .context{background:#101f1d;width:max-content;max-width:300px;margin:0 auto;padding:0 9px}
.sage{background:#e8eee2;color:#163d32}.sage .logo{left:28px;width:222px;top:25px}.sage .eyebrow{top:133px;left:32px;text-align:left;font-size:10px;color:#4e6d58}.sage .headline{top:164px;left:31px;text-align:left;font-size:47px}.sage .action{top:271px;left:33px;text-align:left;font-size:10px}.sage .qr{top:309px;left:109px;width:202px;height:202px;border-radius:12px}.sage .location{top:527px;font-size:11px}.sage .context{display:none}.sage .site{bottom:23px}.leaves{position:absolute;right:-18px;top:102px;width:152px;height:215px;color:#7f9b79;opacity:.45;z-index:-1}.sage:after{content:'';position:absolute;width:540px;height:250px;left:-60px;bottom:-170px;border-radius:50%;background:#d9e3d0;z-index:-1}
.azure{background:#f4f2e9;color:#0a4854}.azure .colour-band{position:absolute;top:0;left:0;right:0;height:224px;background:#0a4854;z-index:-1}.azure .wave{position:absolute;left:0;top:201px;width:420px;height:50px;color:#0a4854;z-index:-1}.azure .logo{top:22px}.azure .eyebrow{top:114px;color:#c0dbdc}.azure .headline{top:140px;font-size:39px;color:#fff9e9}.azure .action{top:250px}.azure .qr{top:280px;left:106px;width:208px;height:208px}.azure .location{top:507px}.azure .context{top:532px}.azure .site{bottom:20px;color:#385f65}
.board{padding:48px 60px 42px;width:2316px;background:#e8e4db}.board-header{display:flex;align-items:flex-end;justify-content:space-between;margin-bottom:35px}.board-header h1{font:400 46px/1 'Cormorant Garamond',Georgia,serif;margin:0 0 10px}.board-header p{font-size:12px;letter-spacing:1.7px;margin:0;text-transform:uppercase;color:#4e5b54}.board-header span{font-size:12px;color:#4e5b54}.board-grid{display:grid;grid-template-columns:repeat(5,420px);gap:24px}.sample .card{box-shadow:0 13px 24px #1b2e2320}.caption{margin-top:22px}.caption h2{font:500 16px Inter,sans-serif;margin:0 0 9px}.caption p{font-size:11px;line-height:1.6;margin:0;color:#4e5b54}.caption small{display:block;font-size:11px;margin-top:7px;color:#4e5b54}
@page{size:105mm 148mm;margin:0}.print-card{width:105mm;height:148mm;break-after:page}.print-card:last-child{break-after:auto}.comparison{width:1122.52px;height:793.7px;padding:31px 80px;break-after:page;background:#e8e4db}.comparison:last-child{break-after:auto}.comparison header{display:flex;align-items:baseline;justify-content:space-between;margin-bottom:20px}.comparison h1{font:400 30px 'Cormorant Garamond',Georgia,serif;margin:0}.comparison p{font-size:10px;letter-spacing:1.2px;margin:0;color:#4e5b54}.comparison .pair{display:flex;justify-content:space-between}.comparison footer{margin-top:15px;font-size:10px;color:#4e5b54;text-align:center}
`;
const html = (body, extra = '') =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Ternopil Dew QR display designs</title><style>${css}${extra}</style></head><body>${body}</body></html>`;

async function card(option, sample) {
  const record = sample.group.cards.find((c) => c.label === sample.label);
  assert(record);
  const qr = await QRCode.toString(record.url, {
    type: 'svg',
    margin: 4,
    errorCorrectionLevel: 'M',
    color: { dark: '#102c29', light: '#ffffff' },
  });
  const headings = {
    signature:
      sample.key === 'room'
        ? 'A little indulgence,<br>just a scan away.'
        : 'Good company.<br>Something delicious.',
    editorial:
      sample.key === 'room'
        ? 'Make yourself<br>at home.'
        : 'Take your time.<br>Find your favourite.',
    midnight: 'Your stay.<br>Beautifully served.',
    sage:
      sample.key === 'room'
        ? 'Slow down.<br>We’ll bring it to you.'
        : 'Sit back.<br>Find something lovely.',
    azure: 'A taste of<br>the good life.',
  };
  const dark = ['signature', 'midnight', 'azure'].includes(option.style);
  return `<article class="card ${option.style}" aria-label="${escape(option.name)} ${sample.label}">
    ${option.style === 'midnight' ? '<div class="arch"></div>' : ''}
    ${option.style === 'azure' ? '<div class="colour-band"></div><svg class="wave" viewBox="0 0 420 50" aria-hidden="true"><path fill="currentColor" d="M0 0H420V20C315 68 148-13 0 36Z"/></svg>' : ''}
    ${option.style === 'sage' ? '<svg class="leaves" viewBox="0 0 150 220" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true"><path d="M145 218C60 148 90 69 42 3M112 177C67 171 46 145 48 111C77 117 104 138 112 177ZM99 139C136 120 144 92 133 67C104 82 94 108 99 139ZM82 96C46 95 22 78 18 45C48 48 75 65 82 96ZM66 55C88 41 94 18 82 2C64 14 59 34 66 55Z"/></svg>' : ''}
    <div class="logo">${dark ? lightLogo : logo}</div><div class="rule"></div><div class="side-rule"></div>
    <div class="eyebrow">${sample.eyebrow}</div><h2 class="headline">${headings[option.style]}</h2>
    <p class="action">${sample.action}</p><div class="qr">${qr}</div>
    <div class="location">${sample.label}</div><div class="context">${sample.context}</div>
    <div class="site">ternopildew.com · Asaba</div>
  </article>`;
}

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage({
    viewport: { width: 2316, height: 950 },
    deviceScaleFactor: 2,
  });
  const set = async (content) => {
    await page.setContent(content);
    await page.evaluate(() => document.fonts.ready);
  };
  const combined = await PDFDocument.create();
  const rendered = new Map();
  for (const option of options) {
    const pair = [];
    for (const sample of samples) {
      const markup = await card(option, sample);
      rendered.set(`${option.id}-${sample.key}`, markup);
      pair.push(markup);
      await set(html(markup));
      await page
        .locator('.card')
        .screenshot({ path: resolve(output, `${option.id}-${sample.key}.png`) });
    }
    const source = html(
      pair.map((markup) => `<section class="print-card">${markup}</section>`).join(''),
      '.print-card{overflow:hidden}.print-card .card{zoom:.9448818}',
    );
    await writeFile(resolve(output, `${option.id}.html`), source);
    await set(source);
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    const document = await PDFDocument.load(pdf);
    assert.equal(document.getPageCount(), 2);
    await writeFile(resolve(output, `${option.id}.pdf`), pdf);
  }
  for (const sample of samples) {
    const board = `<main class="board"><header class="board-header"><div><h1>Ternopil Dew — five ways to welcome your guests.</h1><p>QR display concepts · ${sample.key === 'room' ? 'Nightstand / Room 001' : 'Table tent / Restaurant Table 1'}</p></div><span>Actual hotel logo · live destination QR · 29 October 2026</span></header><div class="board-grid">${options.map((option, index) => `<section class="sample">${rendered.get(`${option.id}-${sample.key}`)}<div class="caption"><h2>${index + 1}. ${option.name}</h2><p>${option.description}</p><small>${option.note}</small></div></section>`).join('')}</div></main>`;
    await set(html(board));
    await page
      .locator('.board')
      .screenshot({ path: resolve(output, `${sample.key}-comparison.png`), scale: 'css' });
  }
  const comparison = options
    .map(
      (option, index) =>
        `<section class="comparison"><header><h1>${index + 1}. ${option.name}</h1><p>TERNOPIL DEW · QR DISPLAY CONCEPT</p></header><div class="pair">${samples.map((sample) => rendered.get(`${option.id}-${sample.key}`)).join('')}</div><footer>Left: room nightstand card. Right: restaurant table card. Sample fronts shown at 105 × 148 mm; table-tent folds will follow the chosen production format.</footer></section>`,
    )
    .join('');
  const comparisonHtml = html(comparison, '@page{size:A4 landscape;margin:0}');
  await set(comparisonHtml);
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  const document = await PDFDocument.load(pdf);
  assert.equal(document.getPageCount(), 5);
  for (const copied of await combined.copyPages(document, document.getPageIndices()))
    combined.addPage(copied);
  await writeFile(resolve(output, 'five-design-options.pdf'), await combined.save());
  await writeFile(resolve(output, 'design-options.json'), JSON.stringify(options, null, 2) + '\n');
  console.log(
    'Created five room/table PNG pairs, five two-page sample PDFs, two comparison boards and a five-page comparison PDF.',
  );
} finally {
  await browser.close();
}
