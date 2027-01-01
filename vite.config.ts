import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['karuta_logo.svg', 'karuta192.png', 'karuta512.png'],
      manifest: {
        name: 'Karuta Dojo',
        short_name: 'Karuta Dojo',
        description: 'Estudia y juega al Kyōgi Karuta en español, japonés y refranes.',
        theme_color: '#d8cfa8',
        background_color: '#d8cfa8',
        display: 'standalone',
        orientation: 'landscape',
        start_url: '/',
        icons: [
          {
            src: 'karuta192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'karuta512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
        ],
      },
      workbox: {
        // Evita cachear de golpe los 300 mp3 en la instalación inicial para que sea rápida;
        // se irán cacheando bajo demanda según juegues o estudies.
        globPatterns: ['**/*.{js,css,html,svg,png,json}'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/audio/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'karuta-audio-cache',
              expiration: {
                maxEntries: 350,
                maxAgeSeconds: 60 * 60 * 24 * 30, // 30 días
              },
            },
          },
        ],
      },
    }),
  ],
});