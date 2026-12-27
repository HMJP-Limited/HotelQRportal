import JsBarcode from 'jsbarcode';
import { retailCode } from '../../../packages/contracts/src/barcode';
export function importCodes(
  rows: string[][],
  products: { id: string; sku: string }[],
  existing: string[],
) {
  const [head, ...rest] = rows;
  if (head?.[0] !== 'SKU' || head[1] !== 'Barcode')
    throw Error('Use the barcode worksheet headings');
  const data = rest.filter((r) => r.some(Boolean));
  if (!data.length || data.length > 250) throw Error('Choose 1 to 250 codes');
  const seen = new Set(existing.map(retailCode));
  const lookup = (sku: string) => {
    const p = products.filter((v) => sku && v.sku === sku);
    if (p.length !== 1) throw Error('Check SKU ' + sku);
    return p[0]!.id;
  };
  return data.map(([sku = '', code = '', label = '', count = '', alt = '', inventory = '']) => {
    const key = retailCode(code),
      units = Number(count || 1);
    if (
      !key ||
      seen.has(key) ||
      !label.trim() ||
      !Number.isSafeInteger(units) ||
      units < 1 ||
      !['true', 'false', ''].includes(inventory.toLowerCase()) ||
      alt === sku
    )
      throw Error('Check barcode row for ' + sku);
    seen.add(key);
    return {
      item: lookup(sku),
      code,
      label,
      units,
      alternative: alt ? lookup(alt) : undefined,
      stockOnly: inventory.toLowerCase() === 'true',
    };
  });
}
export function csvRows(text: string) {
  return text
    .replace(/^\uFEFF/, '')
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      const parts = Array.from((line + ',').matchAll(/(?:"((?:[^"]|"")*)"|([^,"]*)),/g));
      if (parts.map((p) => p[0]).join('') !== line + ',') throw Error('Check the CSV quoting');
      return parts.map((m) => (m[1] ?? m[2] ?? '').replaceAll('""', '"').trim());
    });
}
const esc = (v: string) =>
  v.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
export function labelSheet(
  code: string,
  title: string,
  sub: string,
  width: number,
  height: number,
  count: number,
) {
  if (
    !retailCode(code) ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 100 ||
    ![width, height].every((v) => Number.isFinite(v) && v >= 12 && v <= 220)
  )
    throw Error('Check label size and quantity');
  const output: { encodings?: { data: string }[] } = {};
  JsBarcode(output as any, code, { format: 'CODE128', displayValue: false });
  const bits = output.encodings?.map((v) => v.data).join('');
  if (!bits || width / (bits.length + 24) < 0.18)
    throw Error('Select a wider label for a scannable code');
  const bars = Array.from(
    bits.matchAll(/1+/g),
    (v) => '<rect x="' + (12 + v.index!) + '" width="' + v[0].length + '" height="50"/>',
  ).join('');
  const page =
    '<article><strong>' +
    esc(title) +
    '</strong><div>' +
    esc(sub) +
    '</div><svg xmlns="http://www.w3.org/2000/svg" width="100%" height="50%" preserveAspectRatio="none" viewBox="0 0 ' +
    (bits.length + 24) +
    ' 50">' +
    bars +
    '</svg><div>' +
    esc(code) +
    '</div></article>';
  return (
    '<!DOCTYPE html><html><head><meta charset="utf-8"><style>@page{size:' +
    width +
    'mm ' +
    height +
    'mm;margin:0}body{margin:0;font:' +
    Math.min(3, height / 10) +
    'mm/1.35 sans-serif;text-align:center}article{height:' +
    height * 0.97 +
    'mm;overflow:hidden}article+article{break-before:page}strong,svg,div{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}</style></head><body>' +
    page.repeat(count) +
    '</body></html>'
  );
}
