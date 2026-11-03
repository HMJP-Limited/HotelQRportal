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
  options: {
    manifest: { type: 'string' },
    output: { type: 'string' },
    previous: { type: 'string' },
  },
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
    number: 6,
    id: '06-champagne-deco',
    name: 'Champagne Deco',
    style: 'deco',
    description: 'Champagne · brass · architectural geometry',
    note: 'A light, formal treatment for rooms and dining',
  },
  {
    number: 7,
    id: '07-terracotta-courtyard',
    name: 'Terracotta Courtyard',
    style: 'terracotta',
    description: 'Burnt clay · warm cream · soft curves',
    note: 'Warm and relaxed, with a bolder colour block',
  },
  {
    number: 8,
    id: '08-gallery-minimal',
    name: 'Gallery Minimal',
    style: 'gallery',
    description: 'Ink · white · graphic typography',
    note: 'A contemporary layout with a prominent location label',
  },
  {
    number: 9,
    id: '09-burgundy-reserve',
    name: 'Burgundy Reserve',
    style: 'burgundy',
    description: 'Deep wine · ivory · fine brass details',
    note: 'Rich and understated for evening hospitality',
  },
  {
    number: 10,
    id: '10-asaba-mosaic',
    name: 'Asaba Mosaic',
    style: 'mosaic',
    description: 'Forest green · cream · original geometric pattern',
    note: 'A distinctive pattern inspired by woven geometry',
  },
];
const samples = [
  {
    key: 'room',
    group: manifest.groups.find((g) => g.name === 'Rooms'),
    label: 'Room 001',
    eyebrow: 'IN-ROOM DINING',
    context: 'Delivered to your room',
  },
  {
    key: 'table',
    group: manifest.groups.find((g) => g.name === 'Restaurant'),
    label: 'Table 1',
    eyebrow: 'RESTAURANT',
    context: 'Enjoy dining at your table',
  },
];
const escape = (value) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const css = `${fonts}
*{box-sizing:border-box}body{margin:0;background:#e8e4db;color:#13201e;font-family:Inter,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.card{position:relative;width:420px;height:592px;overflow:hidden;isolation:isolate;background:#f3efe6;color:#0b342f}
.logo{position:absolute;top:27px;left:94px;width:232px;height:80px}.logo svg{width:100%;height:100%}
.eyebrow{position:absolute;top:126px;left:28px;right:28px;text-align:center;font-size:10px;font-weight:500;letter-spacing:2px;line-height:1.3}
.headline{position:absolute;top:153px;left:22px;right:22px;text-align:center;font:400 43px/1.03 'Cormorant Garamond',Georgia,serif;letter-spacing:-.8px;margin:0}
.action{position:absolute;top:254px;left:28px;right:28px;text-align:center;font-size:10px;line-height:1.4;margin:0}
.qr{position:absolute;top:286px;left:103px;width:214px;height:214px;background:white}.qr svg{display:block;width:100%;height:100%}
.location{position:absolute;top:518px;left:28px;right:28px;text-align:center;font-size:12px;font-weight:500;letter-spacing:2px;line-height:1.3;text-transform:uppercase}
.context{position:absolute;top:541px;left:28px;right:28px;text-align:center;font-size:9px;line-height:1.4}
.site{position:absolute;bottom:19px;left:24px;right:24px;text-align:center;font-size:9px;line-height:1.3;letter-spacing:.5px}
.deco{background:#f1e6d0;color:#193b30}.deco:before{content:'';position:absolute;inset:18px;border:1px solid #b48b45}.deco .deco-frame{position:absolute;inset:0;width:420px;height:592px;color:#b48b45;pointer-events:none}.deco .logo{top:25px}.deco .eyebrow{top:129px;color:#6c5835}.deco .headline{top:160px;font-size:44px}.deco .action{top:259px}.deco .qr{top:289px;left:104px;width:212px;height:212px}.deco .location{top:519px}.deco .context{top:541px}.deco .site{bottom:22px;color:#675b45}
.terracotta{background:#f4e7d8;color:#5a2e20}.terracotta .clay-panel{position:absolute;left:0;right:0;top:118px;height:145px;background:#87442f;z-index:-1}.terracotta .clay-panel:after{content:'';position:absolute;right:-65px;bottom:-60px;width:145px;height:145px;border-radius:50%;border:1px solid #e6bd95;opacity:.4}.terracotta .logo{top:22px}.terracotta .eyebrow{top:135px;color:#f4e7d8}.terracotta .headline{top:159px;font-size:40px;color:#fff7e9;line-height:1.0}.terracotta .action{top:279px}.terracotta .qr{top:309px;left:110px;width:200px;height:200px;box-shadow:0 0 0 8px #fffaf2}.terracotta .location{top:528px}.terracotta .context{top:550px}.terracotta .site{bottom:13px;color:#694f40}
.gallery{background:#faf9f4;color:#18211d}.gallery .logo{top:22px;left:29px;width:224px;height:77px}.gallery .gallery-rule{position:absolute;left:30px;right:30px;top:119px;height:2px;background:#18211d}.gallery .eyebrow{top:139px;left:31px;text-align:left;font-size:9px;letter-spacing:1.7px}.gallery .headline{top:169px;left:29px;right:22px;text-align:left;font-family:Inter,sans-serif;font-weight:500;font-size:33px;line-height:1.08;letter-spacing:-1.4px}.gallery .action{top:257px;left:31px;text-align:left;font-size:10px}.gallery .qr{top:289px;left:21px;width:241px;height:241px}.gallery .location,.gallery .context{display:none}.gallery .gallery-meta{position:absolute;left:287px;right:21px;top:315px;border-left:1px solid #909991;padding-left:14px;height:205px}.gallery-meta span{display:block;font-size:10px;letter-spacing:1.5px;text-transform:uppercase}.gallery-meta strong{display:block;font-size:43px;line-height:1.2;font-weight:500;letter-spacing:-2px;margin:8px 0 16px}.gallery-meta small{display:block;font-size:10px;line-height:1.7}.gallery .site{bottom:24px;left:31px;text-align:left;color:#4e5d55}.gallery .gallery-footer-rule{position:absolute;left:31px;right:31px;bottom:48px;height:1px;background:#bec5be}
.burgundy{background:#492536;color:#f5eadc}.burgundy .eyebrow{color:#d9bd88}.burgundy .headline{top:155px;font-size:44px}.burgundy .action{top:258px}.burgundy .qr{top:290px;left:106px;width:208px;height:208px}.burgundy .location{top:524px;color:#e4c796}.burgundy .context{top:548px;color:#efe1d2}.burgundy .site{bottom:15px;color:#dcc8bd}.burgundy .reserve-frame{position:absolute;inset:0;color:#bb995f;width:420px;height:592px;pointer-events:none}.burgundy .reserve-bloom{position:absolute;width:340px;height:340px;left:-245px;top:55px;border-radius:50%;background:#67364b;opacity:.45;z-index:-1}.burgundy:after{content:'';position:absolute;width:320px;height:320px;right:-235px;bottom:65px;border-radius:50%;background:#67364b;opacity:.4;z-index:-1}
.mosaic{background:#f4efe1;color:#0b342f}.mosaic .mosaic-strip{position:absolute;right:0;top:0;width:66px;height:592px}.mosaic .logo{left:25px;top:24px;width:245px;height:84px}.mosaic .eyebrow{top:139px;left:30px;right:90px;text-align:left;font-size:9px;letter-spacing:1.7px}.mosaic .headline{top:167px;left:28px;right:85px;text-align:left;font-size:45px;line-height:1.02}.mosaic .action{top:270px;left:31px;right:85px;text-align:left;font-size:10px}.mosaic .qr{top:300px;left:58px;width:214px;height:214px}.mosaic .location{top:526px;left:31px;right:85px;text-align:left;font-size:12px}.mosaic .context{top:548px;left:31px;right:85px;text-align:left}.mosaic .site{bottom:13px;left:31px;right:85px;text-align:left;font-size:9px;color:#52604d}
.board{width:2316px;padding:47px 60px 42px;background:#e8e4db}.board-header{display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:34px}.board-header h1{font:400 44px/1.1 'Cormorant Garamond',Georgia,serif;margin:0 0 9px}.board-header p{font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#52605c;margin:0}.board-header span{font-size:11px;color:#52605c}.board-grid{display:grid;grid-template-columns:repeat(5,420px);gap:24px}.sample .card{box-shadow:0 14px 25px #172b211c}.caption{margin-top:21px}.caption h2{font:500 16px Inter,sans-serif;margin:0 0 9px}.caption p{font-size:11px;line-height:1.5;color:#52605c;margin:0}.caption small{display:block;font-size:11px;line-height:1.5;color:#52605c;margin-top:6px}
@page{size:105mm 148mm;margin:0}.print-card{width:105mm;height:148mm;break-after:page;overflow:hidden}.print-card:last-child{break-after:auto}.print-card .card{zoom:.9448818}.comparison{width:1122.5px;height:793.7px;background:#e8e4db;padding:31px 80px;break-after:page}.comparison:last-child{break-after:auto}.comparison header{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:20px}.comparison h1{font:400 30px 'Cormorant Garamond',Georgia,serif;margin:0}.comparison header p{font-size:10px;letter-spacing:1.2px;margin:0;color:#52605c}.comparison .pair{display:flex;justify-content:space-between}.comparison footer{font-size:10px;text-align:center;color:#52605c;line-height:1.5;margin-top:15px}
`;
const html = (body, extra = '') =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Ternopil Dew QR designs 6–10</title><style>${css}${extra}</style></head><body>${body}</body></html>`;
async function card(option, sample) {
  const record = sample.group.cards.find((c) => c.label === sample.label);
  assert(record, `Missing ${sample.label}`);
  const qr = await QRCode.toString(record.url, {
    type: 'svg',
    margin: 4,
    errorCorrectionLevel: 'M',
    color: { dark: '#102c29', light: '#ffffff' },
  });
  const headings = {
    deco:
      sample.key === 'room'
        ? 'A stay to savour.<br>Just a scan away.'
        : 'A moment to savour.<br>Just a scan away.',
    terracotta:
      sample.key === 'room' ? 'Settle in.<br>Savour the moment.' : 'Good food.<br>Great moments.',
    gallery:
      sample.key === 'room'
        ? 'A better stay.<br>One simple scan.'
        : 'Find your favourite.<br>One simple scan.',
    burgundy: 'Good taste.<br>At your leisure.',
    mosaic: 'Here for<br>your moments.',
  };
  let decor = '';
  if (option.style === 'deco')
    decor =
      '<svg class="deco-frame" viewBox="0 0 420 592" fill="none" stroke="currentColor" stroke-width="1" aria-hidden="true"><path d="M18 81H30V42H42V30H81V18M339 18V30H378V42H390V81H402M18 511H30V550H42V562H81V574M339 574V562H378V550H390V511H402M46 116H163M257 116H374M196 116L210 108L224 116L210 124Z"/></svg>';
  if (option.style === 'terracotta') decor = '<div class="clay-panel" aria-hidden="true"></div>';
  if (option.style === 'gallery')
    decor = `<div class="gallery-rule"></div><div class="gallery-footer-rule"></div><aside class="gallery-meta"><span>${sample.key === 'room' ? 'Room' : 'Table'}</span><strong>${sample.key === 'room' ? '001' : '1'}</strong><small>${sample.key === 'room' ? 'Delivered to<br>your room' : 'Dining at<br>your table'}</small></aside>`;
  if (option.style === 'burgundy')
    decor =
      '<div class="reserve-bloom"></div><svg class="reserve-frame" viewBox="0 0 420 592" fill="none" stroke="currentColor" stroke-width="1" aria-hidden="true"><path d="M28 28H100M28 28V100M320 28H392V100M28 492V564H100M320 564H392V492M210 114L215 120L210 126L205 120ZM82 313V278H117M303 278H338V313M82 481V516H117M303 516H338V481"/></svg>';
  if (option.style === 'mosaic')
    decor = `<svg class="mosaic-strip" viewBox="0 0 66 592" aria-hidden="true"><defs><pattern id="weave-${sample.key}" width="66" height="66" patternUnits="userSpaceOnUse"><rect width="66" height="66" fill="#0b342f"/><path d="M33 2L64 33L33 64L2 33Z" fill="none" stroke="#b99255" stroke-width="5"/><path d="M33 16L50 33L33 50L16 33Z" fill="#f4efe1"/><path d="M33 25L41 33L33 41L25 33Z" fill="#965a3e"/><path d="M0 0L12 0L0 12ZM66 0V12L54 0ZM0 66V54L12 66ZM66 66H54L66 54Z" fill="#b99255"/></pattern></defs><rect width="66" height="592" fill="url(#weave-${sample.key})"/></svg>`;
  return `<article class="card ${option.style}" aria-label="${escape(option.name)} ${escape(sample.label)}">${decor}<div class="logo">${option.style === 'burgundy' ? lightLogo : logo}</div><div class="eyebrow">${sample.eyebrow}</div><h2 class="headline">${headings[option.style]}</h2><p class="action">Scan to view the menu &amp; order</p><div class="qr">${qr}</div><div class="location">${sample.label}</div><div class="context">${sample.context}</div><div class="site">ternopildew.com · Asaba</div></article>`;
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
  const rendered = new Map();
  for (const option of options) {
    const pair = [];
    for (const sample of samples) {
      const markup = await card(option, sample);
      pair.push(markup);
      rendered.set(`${option.id}-${sample.key}`, markup);
      await set(html(markup));
      const qrBox = await page.locator('.qr').boundingBox();
      assert(qrBox && qrBox.width >= 200 && qrBox.x >= 20 && qrBox.y + qrBox.height < 540);
      await page
        .locator('.card')
        .screenshot({ path: resolve(output, `${option.id}-${sample.key}.png`) });
    }
    const source = html(
      pair.map((markup) => `<section class="print-card">${markup}</section>`).join(''),
    );
    await writeFile(resolve(output, `${option.id}.html`), source);
    await set(source);
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    assert.equal((await PDFDocument.load(pdf)).getPageCount(), 2);
    await writeFile(resolve(output, `${option.id}.pdf`), pdf);
  }
  for (const sample of samples) {
    const board = `<main class="board"><header class="board-header"><div><h1>Ternopil Dew — five new design directions.</h1><p>Options 6–10 · ${sample.key === 'room' ? 'Nightstand / Room 001' : 'Table display / Restaurant Table 1'}</p></div><span>Official hotel logo · live QR codes · design candidates</span></header><div class="board-grid">${options.map((option) => `<section class="sample">${rendered.get(`${option.id}-${sample.key}`)}<div class="caption"><h2>${option.number}. ${option.name}</h2><p>${option.description}</p><small>${option.note}</small></div></section>`).join('')}</div></main>`;
    await set(html(board));
    await page
      .locator('.board')
      .screenshot({ path: resolve(output, `${sample.key}-comparison-6-10.png`), scale: 'css' });
  }
  const comparison = html(
    options
      .map(
        (option) =>
          `<section class="comparison"><header><h1>${option.number}. ${option.name}</h1><p>TERNOPIL DEW · PROPOSED QR DISPLAY</p></header><div class="pair">${samples.map((sample) => rendered.get(`${option.id}-${sample.key}`)).join('')}</div><footer>Left: Room 001. Right: Restaurant Table 1. A6 sample fronts (105 × 148 mm). Designs 6–10 are candidates for selection.</footer></section>`,
      )
      .join(''),
    '@page{size:A4 landscape;margin:0}',
  );
  await set(comparison);
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  const document = await PDFDocument.load(pdf);
  assert.equal(document.getPageCount(), 5);
  await writeFile(resolve(output, 'design-options-6-10.pdf'), pdf);
  if (values.previous) {
    const all = await PDFDocument.create();
    for (const source of [
      await PDFDocument.load(await readFile(resolve(values.previous))),
      document,
    ]) {
      for (const copied of await all.copyPages(source, source.getPageIndices()))
        all.addPage(copied);
    }
    assert.equal(all.getPageCount(), 10);
    await writeFile(resolve(output, 'all-ten-design-options.pdf'), await all.save());
  }
  await writeFile(
    resolve(output, 'design-options-6-10.json'),
    JSON.stringify(options, null, 2) + '\n',
  );
  console.log(
    'Created designs 6–10: 10 PNG fronts, five two-page A6 PDFs, two comparison boards and a five-page comparison PDF.',
  );
} finally {
  await browser.close();
}
