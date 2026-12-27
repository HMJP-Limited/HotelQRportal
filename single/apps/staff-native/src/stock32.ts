import { unzipSync, strFromU8 } from 'fflate';
import { XMLParser } from 'fast-xml-parser';
export function stockLines(text: string) {
  const rows = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((v) => v.replaceAll('"', '').trim())
    .filter(Boolean);
  if (/^sku[,;\t]/i.test(rows[0] || '')) rows.shift();
  if (!rows.length || rows.length > 500 || rows.join('\n').length > 50000)
    throw Error('Use 1 to 500 rows');
  return rows.join('\n');
}
export function workbookRows(bytes: Uint8Array) {
  if (bytes.length > 1000000) throw Error('Limit file size to 1 MB');
  let total = 0;
  const files = unzipSync(bytes, {
    filter: (f) => {
      if (!['xl/sharedStrings.xml', 'xl/worksheets/sheet1.xml'].includes(f.name)) return false;
      total += f.originalSize;
      if (total > 2000000) throw Error('Use a smaller sheet');
      return true;
    },
  });
  function xml(name: string) {
    const s = strFromU8(files[name]!);
    if (/<!DOCTYPE|<!ENTITY|<f[ >]/i.test(s)) throw Error('Use values only');
    return new XMLParser({
      ignoreAttributes: false,
      parseTagValue: false,
      isArray: (n) => ['si', 'row', 'c'].includes(n),
      processEntities: false,
    }).parse(s, true);
  }
  const text = (v: any) => String(v?.['#text'] ?? v ?? '').replaceAll('&amp;', '&');
  const labels = files['xl/sharedStrings.xml']
    ? xml('xl/sharedStrings.xml').sst.si.map((s: any) => text(s.t))
    : [];
  const rows = xml('xl/worksheets/sheet1.xml').worksheet.sheetData.row;
  return rows.map((row: any) => {
    const cells: string[] = [];
    for (const c of row.c || []) {
      if (!/^[A-Z]\d+$/.test(c['@_r'])) throw Error('Check spreadsheet columns');
      const value = c['@_t'] === 's' ? labels[Number(c.v)] : text(c.is?.t ?? c.v);
      if (value === undefined || /[,;\n\r\t]/.test(value)) throw Error('Check spreadsheet cells');
      cells[c['@_r'].charCodeAt(0) - 65] = value;
    }
    return cells;
  }) as string[][];
}
export function workbook(bytes: Uint8Array) {
  return stockLines(
    workbookRows(bytes)
      .map((c) => c.join(','))
      .join('\n'),
  );
}
