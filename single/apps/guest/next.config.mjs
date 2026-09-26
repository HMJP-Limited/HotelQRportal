import path from 'node:path';
import { fileURLToPath } from 'node:url';

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const config = {
  reactStrictMode: true,
  output: 'standalone',
  outputFileTracingRoot: workspaceRoot,
  experimental: {
    serverActions: { bodySizeLimit: '2mb' },
    sri: { algorithm: 'sha384' },
  },
  images: {
    formats: ['image/avif', 'image/webp'],
  },
  async rewrites() {
    const apiHost = process.env.API_URL ?? 'http://hotelqrportal-api:3001';
    return [
      { source: '/api/:path*', destination: `${apiHost}/api/:path*` },
      { source: '/realtime', destination: `${apiHost}/realtime` },
      { source: '/socket.io/:path*', destination: `${apiHost}/socket.io/:path*` },
    ];
  },
};

export default config;
