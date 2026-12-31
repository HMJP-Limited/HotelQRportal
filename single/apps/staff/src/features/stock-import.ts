import { unzipSync, strFromU8 } from 'fflate';

function sheet(bytes: Uint8Array, wide = false) {
  let size = 0;
  const data = unzipSync(bytes, {
    filter: (f) => {
      if (!['xl/sharedStrings.xml', 'xl/worksheets/sheet1.xml'].includes(f.name)) return false;
      size += f.originalSize;
      if (size > 2_000_000) throw Error('Use a smaller sheet');
      return true;
    },
  });
  function xml(key: string) {
    const s = strFromU8(data[key]);
    if (/<!DOCTYPE|<!ENTITY/i.test(s)) throw Error('Invalid sheet');
    const doc = new DOMParser().parseFromString(s, 'application/xml');
    if (doc.querySelector('parsererror')) throw Error('Cannot read worksheet');
    return doc;
  }
  const labels = data['xl/sharedStrings.xml']
    ? Array.from(xml('xl/sharedStrings.xml').querySelectorAll('si'), (n) => n.textContent || '')
    : [];
  return Array.from(xml('xl/worksheets/sheet1.xml').querySelectorAll('row'), (r) => {
    const cells: string[] = [];
    for (const c of r.querySelectorAll('c')) {
      const ref = c.getAttribute('r') || '';
      if (!(wide ? /^[A-J]\d+$/ : /^[A-E]\d+$/).test(ref)) {
        if (c.textContent) throw Error(wide ? 'Use columns A to J' : 'Use columns A to E');
        continue;
      }
      if (c.querySelector('f')) throw Error('Paste values instead of formulas');
      const raw = c.textContent?.trim() || '';
      const value = c.getAttribute('t') === 's' ? labels[Number(raw)] : raw;
      const col = ref.charCodeAt(0) - 65;
      cells[col] =
        col === (wide ? 9 : 4) && /^\d{5}$/.test(value)
          ? new Date((+value - 25569) * 86400000).toISOString().slice(0, 10)
          : value;
    }
    return cells.join(wide ? '\t' : ',');
  });
}
export async function stockFile(file: File, wide = false) {
  if (file.size > 1_000_000) throw Error('Limit file size to 1 MB');
  const lines = file.name.toLowerCase().endsWith('.xlsx')
    ? sheet(new Uint8Array(await file.arrayBuffer()), wide)
    : (await file.text()).split(/\r?\n/);
  if (wide) {
    const rows = lines
      .filter((line) => line.trim())
      .map((line) => {
        if (line.includes('\t')) return line;
        const delimiter = line.includes(';') ? ';' : ',';
        let quoted = false,
          cell = '';
        const fields: string[] = [];
        for (let i = 0; i < line.length; i++) {
          const c = line[i];
          if (c === '"') {
            if (quoted && line[i + 1] === '"') {
              cell += '"';
              i++;
            } else quoted = !quoted;
          } else if (c === delimiter && !quoted) {
            fields.push(cell);
            cell = '';
          } else cell += c;
        }
        if (quoted) throw Error('Check CSV quotation marks');
        return [...fields, cell].join('\t');
      });
    if (/^sku\t/i.test(rows[0]?.trim() ?? '')) rows.shift();
    if (!rows.length || rows.length > 500) throw Error('Use 1 to 500 rows');
    return rows.join('\n');
  }
  const rows = lines.map((l) => l.replaceAll('"', '').trim()).filter(Boolean);
  if (/^sku[,;\t]/i.test(rows[0])) rows.shift();
  if (!rows.length || rows.length > 500) throw Error('Use 1 to 500 rows');
  return rows.join('\n');
}
export async function stockPhoto(file: File) {
  if (file.size > 12000000) throw Error('Use an image below 12 MB');
  const b = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  try {
    for (const [side, quality] of [
      [1200, 0.82],
      [1000, 0.72],
      [900, 0.64],
      [768, 0.62],
      [600, 0.58],
      [480, 0.55],
    ]) {
      const scale = Math.min(1, side / Math.max(b.width, b.height));
      canvas.width = Math.max(1, Math.round(b.width * scale));
      canvas.height = Math.max(1, Math.round(b.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(b, 0, 0, canvas.width, canvas.height);
      const encoded = canvas.toDataURL('image/jpeg', quality).split(',')[1];
      if (encoded && encoded.length <= 350000) return encoded;
    }
    throw Error('Use a smaller image');
  } finally {
    b.close();
  }
}
