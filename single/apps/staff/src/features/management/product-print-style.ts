export const productPrintCss = `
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
