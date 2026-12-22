import { unzipSync, strFromU8 } from 'fflate';

function sheet(bytes: Uint8Array) {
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
      if (!/^[A-E]\d+$/.test(ref)) {
        if (c.textContent) throw Error('Use columns A to E');
        continue;
      }
      if (c.querySelector('f')) throw Error('Paste values instead of formulas');
      const raw = c.textContent?.trim() || '';
      const value = c.getAttribute('t') === 's' ? labels[Number(raw)] : raw;
      const col = ref.charCodeAt(0) - 65;
      cells[col] =
        col === 4 && /^\d{5}$/.test(value)
          ? new Date((+value - 25569) * 86400000).toISOString().slice(0, 10)
          : value;
    }
    return cells.join(',');
  });
}
export async function stockFile(file: File) {
  if (file.size > 1_000_000) throw Error('Limit file size to 1 MB');
  const lines = file.name.toLowerCase().endsWith('.xlsx')
    ? sheet(new Uint8Array(await file.arrayBuffer()))
    : (await file.text()).split(/\r?\n/);
  const rows = lines.map((l) => l.replaceAll('"', '').trim()).filter(Boolean);
  if (/^sku[,;\t]/i.test(rows[0])) rows.shift();
  if (!rows.length || rows.length > 500) throw Error('Use 1 to 500 rows');
  return rows.join('\n');
}
export async function stockPhoto(file: File) {
  if (file.size > 12000000) throw Error('Use an image below 12 MB');
  const b = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1000 / Math.max(b.width, b.height));
  canvas.width = b.width * scale;
  canvas.height = b.height * scale;
  canvas.getContext('2d')!.drawImage(b, 0, 0, canvas.width, canvas.height);
  b.close();
  const encoded = canvas.toDataURL('image/jpeg', 0.72).split(',')[1];
  if (encoded.length > 350000) throw Error('Use a smaller image');
  return encoded;
}
