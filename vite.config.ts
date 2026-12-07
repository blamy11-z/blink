import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  build: {
    rollupOptions: {
      input: { main: 'index.html', looks: 'looks.html' },
    },
  },
  // GitHub Pages serves the app from /blink/.
  base: process.env.BASE ?? '/blink/',
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'og.png'],
      manifest: {
        name: 'Blink — standby hunter',
        short_name: 'Blink',
        description: 'Read your electricity meter light with your phone and find what uses power on standby.',
        theme_color: '#f2eee5',
        background_color: '#f2eee5',
        display: 'standalone',
        orientation: 'portrait',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // The comparison page is its own page, not the app shell.
        navigateFallbackDenylist: [/looks.html/],
        ignoreURLParametersMatching: [/^utm_/, /^look$/, /^v$/],
      },
    }),
  ],
});
