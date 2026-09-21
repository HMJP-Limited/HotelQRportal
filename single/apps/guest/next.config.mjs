const config = {
  reactStrictMode: true,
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
