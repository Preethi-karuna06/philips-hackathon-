import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// React only talks to OUR backend. /api is proxied to Express in development.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': { target: process.env.VITE_API_TARGET || 'http://localhost:4000', changeOrigin: true } } },
});
