import assert from 'node:assert/strict';
import console from 'node:console';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { URL } from 'node:url';
import { chromium } from '@playwright/test';

// Design references only. This script does not access or modify the live hotel.
const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const QRCode = require('qrcode');
const { PDFDocument } = require('pdf-lib');
const sharp = (await import(require.resolve('sharp'))).default;
const { values } = parseArgs({
  options: { manifest: { type: 'string' }, output: { type: 'string' } },
});
assert(values.manifest && values.output, '--manifest and --output are required');
const output = resolve(values.output);
await mkdir(output, { recursive: true, mode: 0o700 });
const manifest = JSON.parse(await readFile(resolve(values.manifest), 'utf8'));
const assets = new URL('../apps/api/assets/qr/', import.meta.url);
const logo = await readFile(new URL('ternopil-dew-logo.svg', assets), 'utf8');
const lightLogo = await readFile(new URL('ternopil-dew-logo-light.svg', assets), 'utf8');
let fonts = '';
for (const [family, file] of [
  ['Inter', 'inter'],
  ['Cormorant Garamond', 'cormorant-garamond'],
])
  for (const weight of [400, 500]) {
    const bytes = await readFile(new URL(`${file}-${weight}.ttf`, assets));
    fonts += `@font-face{font-family:'${family}';font-weight:${weight};src:url(data:font/ttf;base64,${bytes.toString('base64')}) format('truetype')}`;
  }

const options = [
  {
    number: 11,
    id: '11-cobalt-atelier',
    style: 'cobalt',
    name: 'Cobalt Atelier',
    palette: 'Cobalt blue · porcelain · citron',
    description: 'Bold typography and a crisp, asymmetric composition.',
  },
  {
    number: 12,
    id: '12-dew-afterglow',
    style: 'afterglow',
    name: 'Dew Afterglow',
    palette: 'Midnight indigo · teal · soft lavender',
    description: 'A luminous gradient with a calm, contemporary feel.',
  },
  {
    number: 13,
    id: '13-rose-quartz',
    style: 'quartz',
    name: 'Rose Quartz',
    palette: 'Cherry · soft blush · warm white',
    description: 'A warm boutique look with a sculpted QR window.',
  },
  {
    number: 14,
    id: '14-monochrome-studio',
    style: 'studio',
    name: 'Monochrome Studio',
    palette: 'Carbon · chalk · electric citron',
    description: 'A graphic poster layout with a prominent location number.',
  },
  {
    number: 15,
    id: '15-palm-pavilion',
    style: 'pavilion',
    name: 'Palm Pavilion',
    palette: 'Mint · deep forest · apricot',
    description: 'A relaxed resort style with geometric palm details.',
  },
];
const samples = [
  {
    key: 'room',
    group: manifest.groups.find((g) => g.name === 'Rooms'),
    label: 'Room 001',
    eyebrow: 'IN-ROOM DINING',
    context: 'Delivered to your room',
    kind: 'ROOM',
    number: '001',
  },
  {
    key: 'table',
    group: manifest.groups.find((g) => g.name === 'Restaurant'),
    label: 'Table 1',
    eyebrow: 'RESTAURANT',
    context: 'Enjoy dining at your table',
    kind: 'TABLE',
    number: '1',
  },
];
for (const sample of samples) {
  assert(sample.group, `Missing group for ${sample.label}`);
  sample.record = sample.group.cards.find((c) => c.label === sample.label);
  assert(sample.record?.url, `Missing QR for ${sample.label}`);
}
const escape = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const css = `${fonts}
*{box-sizing:border-box}body{margin:0;font-family:Inter,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.card{position:relative;width:420px;height:592px;overflow:hidden;isolation:isolate;background:#f5f3eb;color:#143b33}
.logo{position:absolute;left:30px;top:26px;width:238px;height:82px;z-index:2}.logo svg{display:block;width:100%;height:100%}
.eyebrow{position:absolute;top:129px;left:32px;font-size:9px;line-height:1.4;font-weight:500;letter-spacing:1.9px;z-index:2}
.headline{position:absolute;top:162px;left:30px;right:28px;margin:0;font-size:45px;line-height:1.04;font-weight:500;letter-spacing:-1.9px;z-index:2}
.action{position:absolute;top:269px;left:32px;margin:0;font-size:10px;line-height:1.4;z-index:2}
.qr{position:absolute;left:98px;top:306px;width:224px;height:224px;background:white;z-index:2}.qr svg{display:block;width:100%;height:100%}
.location{position:absolute;left:32px;right:32px;top:535px;text-align:center;font-size:12px;font-weight:500;letter-spacing:1.7px;line-height:1.4;text-transform:uppercase;z-index:2}
.context{position:absolute;top:556px;left:32px;right:32px;text-align:center;font-size:9px;line-height:1.4;z-index:2}
.site{position:absolute;bottom:16px;left:32px;right:32px;text-align:center;font-size:9px;line-height:1.3;letter-spacing:.25px;z-index:2}
.decoration{position:absolute;pointer-events:none;z-index:0}
.cobalt{background:#294ce9;color:#fffdf4}.cobalt .logo{top:25px;left:30px;width:248px}.cobalt .eyebrow{color:#e0e8ff;top:127px}.cobalt .headline{top:159px;font-size:52px;letter-spacing:-2.9px;line-height:1.02}.cobalt .action{top:277px;color:#fffdf4}
.cobalt .orbit{right:-105px;top:92px;width:245px;height:245px;border:1px solid #d7e581;border-radius:50%;opacity:.65}.cobalt .orbit:after{content:'';position:absolute;inset:22px;border:1px solid #d7e581;border-radius:50%}
.cobalt .qr{top:322px;left:164px;width:224px;height:224px;border-radius:4px}.cobalt .side-label{position:absolute;left:32px;top:329px;color:#e8efb1;font-size:10px;letter-spacing:1.6px;line-height:1.4}.cobalt .side-label strong{display:block;font-size:42px;line-height:1.15;letter-spacing:-2.3px;font-weight:500;margin-top:8px}.cobalt .side-label small{display:block;font-size:10px;line-height:1.6;letter-spacing:0;margin-top:17px;max-width:103px;color:#fffdf4}.cobalt .location,.cobalt .context{display:none}.cobalt .site{text-align:left;bottom:21px;color:#e0e8ff}.cobalt .dash{left:32px;top:508px;width:86px;height:5px;background:#dfed8b}
.afterglow{background:#101c35;color:#f3f4ff}.afterglow .atmosphere{inset:0;background:radial-gradient(ellipse at 100% 0%,#58688c99,transparent 52%),radial-gradient(ellipse at 0% 100%,#12756caa,transparent 56%),linear-gradient(150deg,#101b34 25%,#152b3b 75%)}.afterglow .halo{width:330px;height:330px;right:-190px;top:109px;border:1px solid #cbd7f43d;border-radius:50%}.afterglow .halo:after{content:'';position:absolute;inset:22px;border:1px solid #cbd7f430;border-radius:50%}.afterglow .logo{left:91px;top:24px;width:238px}.afterglow .eyebrow{left:32px;right:32px;text-align:center;top:125px;color:#c9def1;letter-spacing:2px}.afterglow .headline{top:163px;text-align:center;font-size:36px;line-height:1.13;letter-spacing:-1.5px;left:25px;right:25px}.afterglow .action{top:260px;left:32px;right:32px;text-align:center;color:#e6edf9}.afterglow .qr{left:93px;top:302px;width:234px;height:234px;border-radius:12px;box-shadow:0 0 0 10px #d7e8f51a}.afterglow .location{top:549px;color:#e1f2ee}.afterglow .context{display:none}.afterglow .site{bottom:10px;color:#cfdfec}.afterglow .light-rule{left:184px;top:140px;width:52px;height:2px;background:#9cdad5}
.quartz{background:#f6e8e3;color:#842c43}.quartz .header-panel{left:0;right:0;top:0;height:121px;background:#842c43}.quartz .logo{left:94px;top:21px;width:232px}.quartz .eyebrow{top:141px;left:31px;color:#842c43}.quartz .headline{top:169px;font-size:38px;line-height:1.08;letter-spacing:-1.9px}.quartz .action{top:265px;left:31px}.quartz .arch{left:90px;top:293px;width:240px;height:238px;border-radius:40px 40px 16px 16px;background:#fff8f2}.quartz .qr{left:106px;top:311px;width:208px;height:208px}.quartz .location{top:543px;font-size:12px}.quartz .context{display:none}.quartz .site{bottom:15px;color:#704c54}.quartz .quartz-mark{right:-40px;top:146px;width:110px;height:110px;border:1px solid #b3627352;border-radius:50%}.quartz .quartz-mark:after{content:'';position:absolute;inset:14px;border:1px solid #b3627352;border-radius:50%}
.studio{background:#181c1a;color:#f7f6f0}.studio .header-panel{left:0;right:0;top:0;height:112px;background:#f7f6f0}.studio .logo{left:25px;top:19px;width:242px}.studio .citron-block{right:27px;top:32px;width:42px;height:42px;background:#dae984}.studio .eyebrow{top:131px;left:31px;font-size:9px;color:#dce987}.studio .headline{top:155px;left:29px;font-size:45px;line-height:1.01;letter-spacing:-1.8px}.studio .action{display:none}.studio .lower-panel{left:0;right:0;top:313px;bottom:0;background:#f7f6f0}.studio .qr{left:21px;top:328px;width:231px;height:231px}.studio .location,.studio .context{display:none}.studio .side-label{position:absolute;top:356px;left:279px;right:22px;color:#181c1a;font-size:10px;line-height:1.4;letter-spacing:1.6px;border-left:1px solid #a9b1a9;padding-left:13px;height:180px}.studio .side-label strong{display:block;font-size:43px;letter-spacing:-2.5px;line-height:1.2;font-weight:500;margin-top:7px}.studio .side-label small{display:block;font-size:9px;line-height:1.6;letter-spacing:0;margin-top:20px}.studio .site{left:31px;bottom:13px;text-align:left;color:#35443a;font-size:9px}.studio .micro-action{position:absolute;right:24px;top:286px;font-size:9px;letter-spacing:.15px;color:#e3ead8}
.pavilion{background:#dfefe5;color:#163e35}.pavilion .logo{left:28px;top:24px;width:239px}.pavilion .eyebrow{top:137px;left:32px;color:#365d50}.pavilion .headline{top:166px;font-family:'Cormorant Garamond',serif;font-size:45px;line-height:1.02;letter-spacing:-1px}.pavilion .action{top:269px}.pavilion .lower-panel{left:0;right:0;top:407px;bottom:0;background:#163e35}.pavilion .sun{right:-40px;top:-47px;width:158px;height:158px;border-radius:50%;background:#edb28a}.pavilion .palm{right:-10px;top:119px;width:131px;height:160px;color:#55957d;opacity:.5}.pavilion .qr{left:94px;top:309px;width:232px;height:232px;box-shadow:0 0 0 9px #fffdf6}.pavilion .location{top:561px;color:#f2f3e4;font-size:11px}.pavilion .context{display:none}.pavilion .site{bottom:10px;left:32px;right:32px;text-align:left;color:#f2f3e4;font-size:8px}.pavilion .apricot-rule{left:300px;bottom:16px;width:86px;height:3px;background:#edb28a}
`;

async function card(option, sample) {
  const qr = await QRCode.toString(sample.record.url, {
    type: 'svg',
    margin: 4,
    errorCorrectionLevel: 'M',
    color: { dark: '#102c29', light: '#ffffff' },
  });
  const headings = {
    cobalt: sample.key === 'room' ? 'Your stay.<br>Your way.' : 'Your table.<br>Your taste.',
    afterglow: 'Service,<br>beautifully simple.',
    quartz:
      sample.key === 'room' ? 'Stay in.<br>Dine beautifully.' : 'Good food.<br>Lovely moments.',
    studio: 'SCAN.<br>ORDER.<br>ENJOY.',
    pavilion: 'Slow moments.<br>Lovely flavours.',
  };
  const side = `<aside class="side-label">${sample.kind}<strong>${sample.number}</strong><small>${sample.key === 'room' ? 'Delivered to<br>your room' : 'Dining at<br>your table'}</small></aside>`;
  const decor = {
    cobalt: `<div class="decoration orbit"></div><div class="decoration dash"></div>${side}`,
    afterglow:
      '<div class="decoration atmosphere"></div><div class="decoration halo"></div><div class="decoration light-rule"></div>',
    quartz:
      '<div class="decoration header-panel"></div><div class="decoration quartz-mark"></div><div class="decoration arch"></div>',
    studio: `<div class="decoration header-panel"></div><div class="decoration citron-block"></div><div class="decoration lower-panel"></div><div class="micro-action">Scan to view the menu &amp; order</div>${side}`,
    pavilion:
      '<div class="decoration lower-panel"></div><div class="decoration sun"></div><svg class="decoration palm" viewBox="0 0 131 160" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M110 159C87 105 74 55 47 20M47 20C24 2 5 5 2 25C21 22 36 21 47 20ZM47 20C24 29 15 42 17 65C33 50 43 36 47 20ZM47 20C39 47 44 67 59 83C62 59 58 37 47 20ZM47 20C64 27 85 29 108 21C89 9 67 9 47 20ZM47 20C64 40 85 49 110 44C93 26 70 19 47 20ZM47 20C51 49 67 67 91 76C84 48 69 29 47 20Z"/></svg><div class="decoration apricot-rule"></div>',
  };
  const useLight = ['cobalt', 'afterglow', 'quartz'].includes(option.style);
  return `<article class="card ${option.style}" aria-label="${escape(option.name)} — ${escape(sample.label)}">${decor[option.style]}<div class="logo">${useLight ? lightLogo : logo}</div><div class="eyebrow">${sample.eyebrow}</div><h1 class="headline">${headings[option.style]}</h1><p class="action">Scan to view the menu &amp; order</p><div class="qr">${qr}</div><div class="location">${escape(sample.label)}</div><div class="context">${sample.context}</div><div class="site">ternopildew.com · Asaba</div></article>`;
}
const html = (body, extra = '') =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Ternopil Dew — QR options 11–15</title><style>${css}${extra}</style></head><body>${body}</body></html>`;
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const imageCases = [];
const pdfCases = [];
const rendered = new Map();
try {
  const page = await browser.newPage({
    viewport: { width: 420, height: 592 },
    deviceScaleFactor: 4961 / 420,
  });
  await page.route(/^https?:/, (route) => route.abort());
  const set = async (content) => {
    await page.setContent(content);
    await page.evaluate(() => globalThis.document.fonts.ready);
  };
  const combined = { a4: await PDFDocument.create(), a5: await PDFDocument.create() };
  for (const option of options) {
    for (const sample of samples) {
      const source = await card(option, sample);
      rendered.set(`${option.id}-${sample.key}`, source);
      await set(html(source));
      const qr = await page.locator('.qr').boundingBox();
      const headline = await page.locator('.headline').boundingBox();
      assert(
        qr && qr.width >= 200 && qr.x >= 20 && qr.x + qr.width <= 400 && qr.y + qr.height < 580,
      );
      assert(
        headline && headline.y + headline.height <= qr.y - 18,
        `${option.name}: headline overlaps QR`,
      );
      assert(
        await page
          .locator('.headline')
          .evaluate((element) => element.scrollWidth <= element.clientWidth),
        `${option.name}: headline overflows`,
      );
      const raster = await page.locator('.card').screenshot();
      for (const format of ['png', 'jpeg']) {
        const image = sharp(raster)
          .resize(4961, 6993)
          .flatten({ background: '#ffffff' })
          .withMetadata({ density: 600 });
        const file = `${option.id}-${sample.key}.${format}`;
        const bytes = await (
          format === 'png'
            ? image.png({ compressionLevel: 6 })
            : image.jpeg({ quality: 100, chromaSubsampling: '4:4:4' })
        ).toBuffer();
        await writeFile(resolve(output, file), bytes);
        imageCases.push({ file, url: sample.record.url, design: option.number, kind: sample.key });
      }
    }
    for (const [paperSize, width, height] of [
      ['a4', 210, 297],
      ['a5', 148, 210],
    ]) {
      // Use the already-rendered 600 dpi artwork so PDF pagination cannot split a design.
      const document = await PDFDocument.create();
      const targetWidth = (width * 72) / 25.4,
        targetHeight = (height * 72) / 25.4;
      for (const sample of samples) {
        const picture = await document.embedPng(
          await readFile(resolve(output, `${option.id}-${sample.key}.png`)),
        );
        await picture.embed();
        const factor = Math.max(targetWidth / picture.width, targetHeight / picture.height);
        const faceWidth = picture.width * factor,
          faceHeight = picture.height * factor;
        const sheet = document.addPage([targetWidth, targetHeight]);
        sheet.setTrimBox(0, 0, targetWidth, targetHeight);
        sheet.drawImage(picture, {
          x: (targetWidth - faceWidth) / 2,
          y: (targetHeight - faceHeight) / 2,
          width: faceWidth,
          height: faceHeight,
        });
      }
      assert.equal(document.getPageCount(), 2, `${option.name}: one location per page`);
      document.setTitle(
        `${option.number}. ${option.name} — ${paperSize.toUpperCase()} — design reference`,
      );
      const bytes = await document.save();
      const file = `${option.id}-${paperSize}.pdf`;
      await writeFile(resolve(output, file), bytes);
      pdfCases.push({ file, paperSize, urls: samples.map((sample) => sample.record.url) });
      for (const copied of await combined[paperSize].copyPages(document, document.getPageIndices()))
        combined[paperSize].addPage(copied);
    }
  }
  const boardPage = await browser.newPage({
    viewport: { width: 1696, height: 850 },
    deviceScaleFactor: 1,
  });
  await boardPage.route(/^https?:/, (route) => route.abort());
  const boardCss =
    '.board{width:1696px;padding:32px;background:#eae9e3;color:#172b26}.board header h1{font:500 28px/1.2 Inter,sans-serif;margin:0}.board header p{font:400 13px/1.5 Inter,sans-serif;margin:10px 0 0;color:#4a5b51}.board-grid{display:grid;grid-template-columns:repeat(5,310px);gap:20px;margin-top:26px}.thumb{width:310px;height:437px;overflow:hidden}.thumb>.card{transform:scale(.7380952381);transform-origin:top left}.caption{margin-top:18px}.caption h2{font:500 19px/1.4 Inter,sans-serif;margin:0}.caption p{font:400 13px/1.7 Inter,sans-serif;margin:8px 0 0;color:#4a5b51}';
  for (const sample of samples) {
    const board = `<main class="board"><header><h1>Ternopil Dew — five modern directions</h1><p>Options 11–15 · ${escape(sample.label)} · design references</p></header><div class="board-grid">${options.map((option) => `<section><div class="thumb">${rendered.get(`${option.id}-${sample.key}`)}</div><div class="caption"><h2>${option.number}. ${escape(option.name)}</h2><p>${escape(option.palette.split(' · ').slice(0, 2).join(' · '))}<br>${escape(option.palette.split(' · ')[2])}</p></div></section>`).join('')}</div></main>`;
    await boardPage.setContent(html(board, boardCss));
    await boardPage.evaluate(() => globalThis.document.fonts.ready);
    await boardPage
      .locator('.board')
      .screenshot({ path: resolve(output, `${sample.key}-comparison-11-15.png`), scale: 'css' });
  }
  for (const paperSize of ['a4', 'a5']) {
    const document = combined[paperSize];
    assert.equal(document.getPageCount(), 10);
    const file = `design-options-11-15-${paperSize}.pdf`;
    document.setTitle(`Ternopil Dew — design references 11–15 — ${paperSize.toUpperCase()}`);
    await writeFile(resolve(output, file), await document.save());
    pdfCases.push({
      file,
      paperSize,
      urls: options.flatMap(() => samples.map((sample) => sample.record.url)),
    });
  }
  await writeFile(
    resolve(output, 'preview-manifest.json'),
    JSON.stringify(
      { status: 'reference-previews', options, images: imageCases, pdfs: pdfCases },
      null,
      2,
    ),
  );
  await writeFile(
    resolve(output, 'README.txt'),
    'Ternopil Dew QR design references 11–15. These previews do not activate or change the live hotel.\nEach PDF page contains one full-page design; room and restaurant table samples occupy separate pages.\nPNG/JPEG images are 4961 × 6993 px at 600 dpi. JPEG uses quality 100 and 4:4:4 chroma sampling.\nSample QR codes point to the existing Room 001 and Restaurant Table 1. Print at 100% with borderless mode for edge-to-edge output.\n',
  );
  console.log(
    JSON.stringify({
      designs: options.map((option) => `${option.number}. ${option.name}`),
      fullResolutionImages: imageCases.length,
      individualPdfPages: 20,
      status: 'reference-previews',
    }),
  );
} finally {
  await browser.close();
}
