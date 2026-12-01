import { defineConfig } from 'vite'
import preact from '@preact/preset-vite'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { T } from './src/texte.ts'

export default defineConfig({
  plugins: [
    preact(),
    // Der App-Name in index.html kommt wie alle Texte aus texte.ts
    { name: 'app-name', transformIndexHtml: (html) => html.replaceAll('%APP_NAME%', T.app.name) },
    tailwindcss(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      injectRegister: false,
      injectManifest: { globPatterns: ['**/*.{js,css,html,woff2,png,svg}'] },
      manifest: {
        name: T.app.name,
        short_name: T.app.name,
        description: T.app.beschreibung,
        lang: 'de',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        background_color: '#e4002b',
        theme_color: '#e4002b',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  server: { host: true, proxy: { '/api': 'http://127.0.0.1:8787' } },
  build: { target: 'es2022' },
})
