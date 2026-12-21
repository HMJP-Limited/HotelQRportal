import JsBarcode from 'jsbarcode';
import { strFromU8, unzipSync } from 'fflate';
export function download(file: Blob, name: string) {
  const a = document.createElement('a');
  a.download = name;
  a.href = URL.createObjectURL(file);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export function csv(rows: string[][], name: string) {
  download(
    new Blob(
      [
        rows
          .map((row) =>
            row
              .map(
                (x) =>
                  '"' +
                  String(x ?? '')
                    .replace(/^[=+@-]/, "'$&")
                    .replaceAll('"', '""') +
                  '"',
              )
              .join(','),
          )
          .join('\r\n'),
      ],
      { type: 'text/csv' },
    ),
    name + '.csv',
  );
}
export async function readRows(file: File) {
  if (file.size > 2000000) throw Error('Choose a file under 2 MB');
  if (!/\.xlsx$/i.test(file.name)) {
    const lines = (await file.text()).trim().split(/\r?\n/);
    return lines.map((line) =>
      Array.from((line + ',').matchAll(/(?:"((?:[^"]|"")*)"|([^,]*)),/g), (m) =>
        (m[1] ?? m[2] ?? '').replaceAll('""', '"').trim(),
      ),
    );
  }
  let bytes = 0;
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (f) => {
      if (!/^xl\/(sharedStrings|worksheets\/sheet1)\.xml$/.test(f.name)) return false;
      bytes += f.originalSize;
      if (bytes > 4000000) throw Error('Sheet too large');
      return true;
    },
  });
  function xml(path: string) {
    const raw = files['xl/' + path + '.xml'];
    return new DOMParser().parseFromString(raw ? strFromU8(raw) : '<empty/>', 'application/xml');
  }
  const strings = Array.from(
    xml('sharedStrings').querySelectorAll('si'),
    (s) => s.textContent ?? '',
  );
  const sheet = Array.from(xml('worksheets/sheet1').querySelectorAll('row'), (row) => {
    const values: string[] = [];
    row.querySelectorAll('c').forEach((c) => {
      const ref = c.getAttribute('r') ?? '';
      if (!/^[A-G]\d+$/.test(ref)) return;
      if (c.querySelector('f')) throw Error('Import plain values only');
      const v = c.querySelector('v')?.textContent ?? c.textContent ?? '';
      if (
        (ref.startsWith('B') || ref.startsWith('G')) &&
        /^\d+$/.test(v) &&
        !['s', 'inlineStr', 'str'].includes(c.getAttribute('t') ?? '')
      )
        throw Error('Format barcode cells as text to preserve zeros.');
      values[ref.charCodeAt(0) - 65] = (
        c.getAttribute('t') === 's' ? (strings[Number(v)] ?? '') : v
      ).trim();
    });
    return values;
  });
  // Accept the original shelf checklist and the compact export.
  const start = sheet.findIndex((r) => r[0] === 'Existing SKU' && r[6] === 'Barcode as printed');
  if (start < 0) return sheet;
  return [
    ['SKU', 'Barcode', 'Unit', 'Quantity', 'Alternative SKU', 'Inventory only'],
    ...sheet
      .slice(start + 1)
      .filter((r) => r[6])
      .map((r) => [r[0] ?? '', r[6] ?? '', r[5] ?? '', '1', '', 'false']),
  ];
}
export async function labelFile(
  width: number,
  height: number,
  title: string,
  sub: string,
  code: string,
  format: string,
  count: number,
) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  JsBarcode(svg, code, {
    format: 'CODE128',
    width: 3,
    height: 180,
    margin: 32,
    displayValue: false,
  });
  const modules = Number.parseFloat(svg.getAttribute('width')!) / 3;
  if (width / modules < 0.18) throw Error('Select a wider label for a scannable code.');
  const bar = document.createElementNS(svg.namespaceURI, 'g');
  bar.setAttribute('transform', 'translate(0 90)');
  while (svg.firstChild) bar.append(svg.firstChild);
  svg.append(bar);
  const w = modules * 3;
  svg.setAttribute('viewBox', '0 0 ' + w + ' 398');
  svg.setAttribute('width', width + 'mm');
  svg.setAttribute('height', height + 'mm');
  svg.setAttribute('preserveAspectRatio', 'none');
  const bg = document.createElementNS(svg.namespaceURI, 'rect');
  bg.setAttribute('width', '100%');
  bg.setAttribute('height', '100%');
  bg.setAttribute('fill', 'white');
  svg.prepend(bg);
  [title, sub, code].forEach((v, i) => {
    const text = document.createElementNS(svg.namespaceURI, 'text');
    text.setAttribute('x', '50%');
    text.setAttribute('y', String([40, 81, 371][i]));
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('font-family', 'sans-serif');
    text.setAttribute(
      'font-size',
      String(Math.min(i === 1 ? 27 : 33, (w * 1.25) / Math.max(v.length, 1))),
    );
    text.textContent = v;
    svg.append(text);
  });
  const blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' });
  if (format === 'SVG') return download(blob, 'label.svg');
  const img = new Image();
  img.src = URL.createObjectURL(blob);
  try {
    await img.decode();
  } finally {
    URL.revokeObjectURL(img.src);
  }
  const c = document.createElement('canvas');
  c.width = width * 24;
  c.height = height * 24;
  const g = c.getContext('2d')!;
  g.fillStyle = 'white';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  if (format === 'PNG' || format === 'JPEG')
    return c.toBlob(
      (b) => b && download(b, 'label.' + format.toLowerCase()),
      'image/' + format.toLowerCase(),
      1,
    );
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create(),
    image = await doc.embedPng(c.toDataURL());
  const mm = 72 / 25.4,
    sheet = format === 'A4',
    cols = sheet ? Math.floor(200 / width) : 1,
    rows = sheet ? Math.floor(287 / height) : 1;
  for (let i = 0; i < count;) {
    const page = doc.addPage(sheet ? [210 * mm, 297 * mm] : [width * mm, height * mm]);
    for (let k = 0; k < cols * rows && i < count; k++, i++)
      page.drawImage(image, {
        width: width * mm,
        height: height * mm,
        x: ((sheet ? 5 : 0) + (k % cols) * width) * mm,
        y: page.getHeight() - ((sheet ? 5 : 0) + (1 + Math.floor(k / cols)) * height) * mm,
      });
  }
  download(
    new Blob([new Uint8Array(await doc.save())], { type: 'application/pdf' }),
    'hotel-sku.pdf',
  );
}
