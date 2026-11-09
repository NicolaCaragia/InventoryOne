import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath } from 'node:url';

// In sviluppo (npm run dev) le chiamate /api vanno al server FastAPI su :8000 (stessa origine, quindi i cookie funzionano).
const API = process.env.VITE_API_TARGET ?? 'http://localhost:8000';
// La build finisce dove la serve FastAPI; nel container Docker si cambia con WEB_OUT.
const outDir = process.env.WEB_OUT ?? fileURLToPath(new URL('../backend/app/web', import.meta.url));

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['apple-touch-icon.png', 'favicon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'],
      manifest: {
        id: '/',
        name: 'InventoryOne',
        short_name: 'InventoryOne',
        description: 'Inventario clienti, installazioni e asset',
        lang: 'it',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#f6f6f4',
        theme_color: '#f6f6f4',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Solo la "guscio" dell'app (HTML, JS, CSS, icone) va in cache. I dati (/api) non vengono mai memorizzati sul telefono.
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/healthz/],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  server: { port: 5173, proxy: { '/api': { target: API, changeOrigin: false }, '/healthz': { target: API } } },
  build: { outDir, emptyOutDir: true, sourcemap: false, target: 'es2022' },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
