import { zipSync, strToU8 } from 'fflate';

export function stockWorkbook(rows: string[][]) {
  const clean = (v: string) =>
    v
      .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;');
  const base = 'http://schemas.openxmlformats.org/';
  const sheet = base + 'spreadsheetml/2006/main';
  const rel = base + 'officeDocument/2006/relationships';
  const link = (type: string, target: string) =>
    strToU8(
      `<Relationships xmlns="${base}package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${type}" Target="${target}"/></Relationships>`,
    );
  const data = rows
    .map(
      (cells, n) =>
        `<row r="${n + 1}">${cells.map((c, i) => `<c r="${String.fromCharCode(65 + i)}${n + 1}" t="inlineStr"><is><t xml:space="preserve">${clean(c)}</t></is></c>`).join('')}</row>`,
    )
    .join('');
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  return zipSync({
    '[Content_Types].xml': strToU8(
      `<Types xmlns="${base}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}.worksheet+xml"/></Types>`,
    ),
    '_rels/.rels': link('officeDocument', 'xl/workbook.xml'),
    'xl/workbook.xml': strToU8(
      `<workbook xmlns="${sheet}" xmlns:r="${rel}"><sheets><sheet name="Inventory" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': link('worksheet', 'worksheets/sheet1.xml'),
    'xl/worksheets/sheet1.xml': strToU8(
      `<worksheet xmlns="${sheet}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="8" width="28" customWidth="1"/></cols><sheetData>${data}</sheetData></worksheet>`,
    ),
  });
}
