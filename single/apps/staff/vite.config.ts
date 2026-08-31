import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { TanStackRouterVite } from '@tanstack/router-plugin/vite';
import { resolve } from 'node:path';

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
    proxy: {
      '/api': { target: 'http://hotelqrportal:3001', changeOrigin: true },
      '/realtime': { target: 'ws://hotelqrportal:3001', ws: true },
      '/socket.io': { target: 'ws://hotelqrportal:3001', ws: true },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
});
