const { getDefaultConfig } = require('expo/metro-config');
const fs = require('node:fs');
const path = require('node:path');
const config = getDefaultConfig(__dirname);
const shared = ['../../packages/contracts/src', '../staff/src/desktop'].map(
  (dir) => path.resolve(__dirname, dir) + path.sep,
);
// Bundle the same licensed typefaces the API embeds, including for cold offline starts.
const renderer = path.resolve(__dirname, '../api/src/order/receipt-pdf.ts');
const fontFile = path.resolve(__dirname, '.expo/receipt-fonts.js');
const fonts = {};
for (const family of ['compact', 'inter']) {
  for (const weight of [400, 500]) {
    const name = family + '-' + weight;
    fonts[name] = fs.readFileSync(
      path.resolve(__dirname, '../api/assets/receipt', name + '.ttf'),
      'base64',
    );
  }
}
fs.mkdirSync(path.dirname(fontFile), { recursive: true });
const bundle = 'module.exports = ' + JSON.stringify(fonts);
if (!fs.existsSync(fontFile) || fs.readFileSync(fontFile, 'utf8') !== bundle)
  fs.writeFileSync(fontFile, bundle);
const fallback = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, name, platform) => {
  if (context.originModulePath === path.resolve(shared[1], 'print-rules.ts')) {
    if (name === '../lib/api.js')
      return { type: 'sourceFile', filePath: path.resolve(__dirname, 'src/print-api.ts') };
    if (name === '@hotelqr/contracts')
      return {
        type: 'sourceFile',
        filePath: path.resolve(shared[0], 'schemas/print-management.ts'),
      };
  }
  if (context.originModulePath === renderer) {
    if (name === '../payment/collections-policy.js')
      return {
        type: 'sourceFile',
        filePath: path.resolve(__dirname, '../api/src/payment/collections-policy.ts'),
      };
    if (name === './receipt-platform.js')
      return {
        type: 'sourceFile',
        filePath: path.resolve(__dirname, 'src/receipt-platform.native.ts'),
      };
    if (name === '@hotelqr/contracts')
      return {
        type: 'sourceFile',
        filePath: path.resolve(shared[0], 'schemas/receipt-printing.ts'),
      };
  }
  // Only these dependency-free report helpers are shared with the API.
  if (name.endsWith('.js')) {
    const target = path.resolve(path.dirname(context.originModulePath), name);
    for (const helper of ['print-dates', 'stock-entries']) {
      const base = path.resolve(__dirname, '../api/src/reports', helper);
      if (target === base + '.js') return { type: 'sourceFile', filePath: base + '.ts' };
    }
  }
  // Shared Node ESM contracts specify .js even when Metro loads their TypeScript source.
  const contracts = shared.find((root) => context.originModulePath.startsWith(root));
  if (contracts && name.startsWith('./') && name.endsWith('.js')) {
    const source = path.resolve(path.dirname(context.originModulePath), name.slice(0, -3) + '.ts');
    if (source.startsWith(contracts) && fs.existsSync(source))
      return { type: 'sourceFile', filePath: source };
  }
  return (fallback ?? context.resolveRequest)(context, name, platform);
};
module.exports = config;
