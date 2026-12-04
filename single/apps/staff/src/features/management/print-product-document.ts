import type { ProductDocument } from './product-document.js';

export function printProductDocument(report: ProductDocument) {
  const view = window.open('about:blank', '_blank');
  if (!view) throw new Error('Allow the print window or download the PDF to print it.');
  view.opener = null;
  const doc = view.document;
  doc.documentElement.lang = 'en';
  doc.title = report.property + ' · ' + (report.detailed ? 'Product details' : 'Product list');
  const style = doc.createElement('style');
  style.textContent = `
    @page {size:A4; margin:15mm;}
    *{box-sizing:border-box}
    body{font:10pt/1.45 system-ui,sans-serif;color:#153a30;margin:0 auto;padding:24px;max-width:900px;}
    h1{font-size:18pt;margin:0} header p{margin:4px 0}
    h2{font-size:13pt;margin:20px 0 6px;break-after:avoid}
    table{width:100%;border-collapse:collapse;table-layout:fixed} th,td{padding:5px 7px;text-align:left;vertical-align:top;overflow-wrap:anywhere;white-space:pre-line;border-bottom:1px solid #bdcfc6}
    th{background:#e8f0ec;} thead{display:table-header-group} tr{break-inside:avoid}
    button{float:right;padding:10px 18px;font:inherit;cursor:pointer}
    @media print{body{padding:0;max-width:none}button{display:none}}
  `;
  doc.head.append(style);
  function add<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, text?: string) {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = text;
    parent.append(node);
    return node;
  }
  const header = add(doc.body, 'header');
  add(header, 'button', 'Print').onclick = () => view.print();
  add(header, 'h1', report.property);
  add(
    header,
    'p',
    report.scope + ' · ' + report.count + ' ' + (report.count === 1 ? 'product' : 'products'),
  );
  add(header, 'p', report.date);
  for (const section of report.sections) {
    add(doc.body, 'h2', section.title);
    const table = add(doc.body, 'table');
    const cols = add(table, 'colgroup');
    for (const fraction of section.widths) add(cols, 'col').style.width = fraction * 100 + '%';
    const headings = add(add(table, 'thead'), 'tr');
    for (const label of section.columns) add(headings, 'th', label).scope = 'col';
    const body = add(table, 'tbody');
    for (const values of section.rows) {
      const row = add(body, 'tr');
      for (const value of values) add(row, 'td', value);
    }
  }
  view.focus();
  view.requestAnimationFrame(() => view.requestAnimationFrame(() => view.print()));
}
