import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { TanStackRouterVite } from '@tanstack/router-plugin/vite';
import { resolve } from 'node:path';

// Docker supplies its service hostname; native development and CI use loopback.
const apiTarget = process.env.API_URL ?? 'http://localhost:3001';
const socketTarget = apiTarget.replace(/^http/, 'ws');
const proxy = {
  '/api': { target: apiTarget, changeOrigin: true },
  '/realtime': { target: socketTarget, ws: true },
  '/socket.io': { target: socketTarget, ws: true },
};

export default defineConfig({
  base: '/staff/',
  plugins: [TanStackRouterVite({ target: 'react', autoCodeSplitting: true }), react()],
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 3002,
    allowedHosts: true,
    proxy,
  },
  preview: { port: 3002, proxy },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
});
