import type { ProductPortrait, ProductDocument } from './product-document.js';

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
    header{border-top:5px solid var(--accent);padding-block:12px;border-bottom:1px solid #d6c6a9}
    header img{width:140px;height:50px;object-fit:contain;background:white;margin-bottom:8px}
    h2,strong{color:var(--accent)}
    .cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
    article{border:1px solid #ced9d3;padding:10px;display:grid;grid-template-columns:62px minmax(0,1fr);gap:10px;break-inside:avoid}
    img,.no-photo{width:62px;height:62px;object-fit:contain;background:#faf9f6}
    .no-photo{display:grid;place-items:center;font-size:8pt}
    article strong,article small{display:block;overflow-wrap:anywhere}
    article footer{grid-column:1/-1;display:flex;justify-content:space-between;border-top:1px solid #ced9d3;padding-top:5px}
    .details{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;align-items:start}.details section{break-inside:avoid;border:1px solid #ced9d3;padding:8px}.details td,.details th{font-size:9pt;padding:2px 4px}.detail-title{display:flex;align-items:center;gap:12px;break-after:avoid;margin-top:18px}
    .blue .cards{grid-template-columns:repeat(2,minmax(0,1fr))}
    .blue article{grid-template-columns:186px minmax(0,1fr);align-items:center}
    .red article{grid-template-columns:minmax(0,1fr);grid-template-rows:auto 1fr auto}
    .red article :is(img,.no-photo){justify-self:center}
    :is(.red,.blue) :is(article,.detail-title) :is(img,.no-photo){width:186px;height:186px;flex:none}
    :is(.red,.blue) .detail-title{margin:0 0 8px}
    :is(.red,.blue) .detail-title h2{font-size:11pt;margin:0;min-width:0}
    article,.detail-title{overflow-wrap:anywhere}
    article footer{gap:4px;flex-wrap:wrap}
    @media print{body{padding:0;max-width:none}button{display:none}}
  `;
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
  add(header, 'p', report.date);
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
