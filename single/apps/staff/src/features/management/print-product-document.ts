import { productPrintCss } from './product-print-style.js';
import type { ProductPortrait, ProductDocument } from './product-document.js';

export function printProductDocument(report: ProductDocument) {
  const view = window.open('about:blank', '_blank');
  if (!view) throw new Error('Allow the print window or download the PDF to print it.');
  view.opener = null;
  const doc = view.document;
  doc.documentElement.lang = 'en';
  doc.title = report.property + ' · ' + (report.detailed ? 'Product details' : 'Product list');
  const style = doc.createElement('style');
  style.textContent = productPrintCss;
  doc.head.append(style);
  doc.body.className = report.accent;
  function add<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, text?: string) {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = text;
    parent.append(node);
    return node;
  }
  doc.body.style.setProperty(
    '--accent',
    report.accent === 'red' ? '#6e1d2b' : report.accent === 'blue' ? '#193e66' : '#153a30',
  );
  const pending: Promise<unknown>[] = [];
  function photo(parent: HTMLElement, p: ProductPortrait) {
    if (!p.url) {
      add(parent, 'span', 'No photo').className = 'no-photo';
      return;
    }
    const img = add(parent, 'img');
    img.alt = p.name;
    img.style.objectFit = p.fit;
    img.src = p.url;
    pending.push(
      img.decode().catch(() => {
        const label = doc.createElement('span');
        label.className = 'no-photo';
        label.textContent = 'Unavailable';
        img.replaceWith(label);
      }),
    );
  }
  const header = add(doc.body, 'header');
  add(header, 'button', 'Print').onclick = () => view.print();
  if (report.logoUrl) {
    const logo = add(header, 'img');
    logo.alt = report.property + ' logo';
    logo.src = report.logoUrl;
    pending.push(logo.decode().catch(() => logo.remove()));
  }
  add(header, 'h1', report.property);
  add(
    header,
    'p',
    report.scope + ' · ' + report.count + ' ' + (report.count === 1 ? 'product' : 'products'),
  );
  for (const [label, value] of report.dates) add(header, 'p', label + ': ' + value);
  for (const group of report.categories) {
    add(doc.body, 'h2', group.name);
    if (!report.detailed) {
      const section = report.sections[0];
      const cards = add(doc.body, 'div');
      cards.className = 'cards';
      section.rows.slice(group.start, group.end).forEach((row, i) => {
        const item = report.portraits[group.start + i],
          card = add(cards, 'article');
        photo(card, item);
        const description = add(card, 'div');
        add(description, 'small', item.sku);
        add(description, 'strong', item.name);
        add(description, 'span', row[1]);
        const foot = add(card, 'footer');
        add(foot, 'span', row[2]);
        add(foot, 'strong', row[3]);
      });
      continue;
    }
    const details = add(doc.body, 'div');
    details.className = 'details';
    for (let index = group.start; index < group.end; index++) {
      const section = report.sections[index];
      const card = add(details, 'section');
      const head = add(card, 'div');
      head.className = 'detail-title';
      photo(head, report.portraits[index]);
      add(head, 'h2', section.title);
      const table = add(card, 'table');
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
  }
  view.focus();
  void Promise.all(pending).then(() => {
    if (!view.closed)
      view.requestAnimationFrame(() => view.requestAnimationFrame(() => view.print()));
  });
}
