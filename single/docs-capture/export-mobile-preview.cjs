const { existsSync, writeFileSync, rmSync } = require('node:fs');
const { resolve } = require('node:path');
const { execFileSync } = require('node:child_process');

if (process.env.HOTELQR_DOCS_FIXTURES !== '1')
  throw new Error('Documentation fixture opt-in required');
const mobile = resolve(__dirname, '../apps/mobile');
const configPath = resolve(mobile, 'metro.config.cjs');
if (existsSync(configPath) || existsSync(resolve(mobile, 'metro.config.js'))) {
  throw new Error('Refusing to overwrite an existing Metro configuration');
}
writeFileSync(
  configPath,
  `const { getDefaultConfig } = require('expo/metro-config');
const { resolve } = require('node:path');
const config = getDefaultConfig(__dirname);
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === 'web' && moduleName === 'expo-secure-store') {
    return { filePath: resolve(__dirname, '../../docs-capture/secure-store-preview.cjs'), type: 'sourceFile' };
  }
  return context.resolveRequest(context, moduleName, platform);
};
module.exports = config;
`,
);
try {
  execFileSync(
    'pnpm',
    ['exec', 'expo', 'export', '--platform', 'web', '--output-dir', 'docs-web'],
    {
      cwd: mobile,
      stdio: 'inherit',
      env: { ...process.env, EXPO_PUBLIC_API_URL: '/' },
    },
  );
} finally {
  rmSync(configPath, { force: true });
}
