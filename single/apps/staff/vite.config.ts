import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { TanStackRouterVite } from '@tanstack/router-plugin/vite';
import { resolve } from 'node:path';

// Every environment uses an explicit named service origin.
const apiTarget = process.env.API_URL ?? 'http://hotelqrportal-api:3001';
const socketTarget = apiTarget.replace(/^http/, 'ws');
const proxy = {
  '/api': { target: apiTarget, changeOrigin: true },
  '/realtime': { target: socketTarget, ws: true },
  '/socket.io': { target: socketTarget, ws: true },
};

export default defineConfig({
  base: '/',
  plugins: [TanStackRouterVite({ target: 'react', autoCodeSplitting: true }), react()],
  resolve: {
    alias: {
      './receipt-platform.js': resolve(__dirname, 'src/desktop/receipt-platform.web.ts'),
      '@': resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 3002,
    allowedHosts: true,
    headers: {
      // TLS-only policy is applied by the production Caddy edge. Keeping it out
      // of Vite also lets named internal HTTP origins load their own assets.
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy':
        'camera=(self), microphone=(), geolocation=(), usb=(), browsing-topics=()',
      'X-Frame-Options': 'DENY',
      'X-Permitted-Cross-Domain-Policies': 'none',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy':
        "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self' https:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https: ws: wss:; worker-src 'self' blob:; manifest-src 'self'",
    },
    proxy,
  },
  preview: { port: 3002, proxy },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        station: resolve(__dirname, 'attendance/index.html'),
      },
    },
    outDir: 'dist',
    sourcemap: true,
  },
});
