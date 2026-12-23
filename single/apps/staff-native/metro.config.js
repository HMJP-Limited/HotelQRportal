const { getDefaultConfig } = require('expo/metro-config');
const fs = require('node:fs');
const path = require('node:path');
const config = getDefaultConfig(__dirname);
const shared = ['../../packages/contracts/src', '../staff/src/desktop'].map(
  (dir) => path.resolve(__dirname, dir) + path.sep,
);
const fallback = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, name, platform) => {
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
