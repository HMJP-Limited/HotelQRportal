const fs = require('node:fs'),
  path = require('node:path');
const output = path.resolve(process.argv[2], 'samples');
fs.mkdirSync(output, { recursive: true });
const items = [];
for (const group of ['blue', 'red']) {
  for (const { sku, name, price_minor, category_name, category_code } of require(
    '../../config/hotel/' + group + '-menu.json',
  ).items) {
    if (!/^TDH-(RED|BLUE)-\d+$/.test(sku) || !price_minor) continue;
    fs.copyFileSync(
      '../../config/hotel/product-images/' + sku + '.webp',
      path.join(output, sku + '.webp'),
    );
    items.push({
      id: sku,
      sku,
      name,
      priceMinor: String(price_minor),
      imageUrl: '/samples/' + sku + '.webp',
      photoFit: group === 'red' ? 'contain' : 'cover',
      category: { id: category_code, name: category_name },
      modifierGroups: [],
      allergenTags: [],
    });
  }
}
fs.writeFileSync(output + '/items.json', JSON.stringify(items));
