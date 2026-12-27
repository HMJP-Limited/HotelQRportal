type Product = { sku: string; unit: string; name: string; cost: number | null };
export function checkSheet(text: string, items: Product[], opening: boolean, today: string) {
  const index = new Map(items.map((i) => [i.sku.toLowerCase(), i]));
  const seen = new Set<string>();
  let total = 0;
  const rows = text
    .trim()
    .split(/\r?\n/)
    .map((row, n) => {
      const fields = row.split(/[,;\t]/).map((x) => x.trim());
      const [sku, qty, cost, batch, expiry] = fields;
      const item = index.get(sku.toLowerCase());
      const fail = (reason: string) => new Error('Row ' + (n + 1) + ' · ' + sku + ' · ' + reason);
      if (!item || fields.length > (opening ? 5 : 3))
        throw fail('Check the SKU, location and columns.');
      if (seen.has(item.sku)) throw fail('Duplicate product.');
      seen.add(item.sku);
      if (!/^\d{1,10}$/.test(qty) || +qty < 1 || +qty > 1000000000 || (!opening && +qty !== 1))
        throw fail(opening ? 'Enter a positive whole count.' : 'Use 1 for the base unit.');
      const minor = Math.round(+cost * 100);
      if (!/^\d{1,8}(\.\d{1,2})?$/.test(cost) || minor < 1 || minor > 2147483647)
        throw fail('Enter a positive unit cost with up to two decimals.');
      if (opening) {
        if (!batch || batch.length > 100) throw fail('Enter the physical batch reference.');
        if (
          expiry &&
          (!/^\d{4}-\d\d-\d\d$/.test(expiry) ||
            expiry < today ||
            !Number.isFinite(Date.parse(expiry)) ||
            new Date(expiry).toISOString().slice(0, 10) !== expiry)
        )
          throw fail('Check expiry in YYYY-MM-DD format.');
        if (minor * +qty > 1000000000) throw fail('Stock value exceeds the movement limit.');
      }
      total += minor * +qty;
      return { item, qty: +qty, minor, batch, expiry };
    });
  if (rows.length > 500 || !Number.isSafeInteger(total))
    throw Error('Split the file into smaller batches of up to 500 products.');
  return { rows, total };
}
