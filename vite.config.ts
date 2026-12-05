import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    chunkSizeWarningLimit: 500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('@phosphor-icons')) {
            return 'vendor-icons';
          }
          if (
            id.includes('/react/') ||
            id.includes('/react-dom/') ||
            id.includes('/scheduler/') ||
            id.includes('/zustand/')
          ) {
            return 'vendor-react';
          }
          if (
            id.includes('recharts') ||
            id.includes('/d3-') ||
            id.includes('victory-vendor')
          ) {
            return 'vendor-charts';
          }
          if (
            id.includes('/dexie/') ||
            id.includes('/date-fns/') ||
            id.includes('/zod/')
          ) {
            return 'vendor-db';
          }
          if (
            id.includes('/motion/') ||
            id.includes('framer-motion') ||
            id.includes('/vaul/') ||
            id.includes('/sonner/') ||
            id.includes('canvas-confetti') ||
            id.includes('@radix-ui')
          ) {
            return 'vendor-motion-ui';
          }
          return undefined;
        },
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // Chế độ prompt: hỏi người dùng trước khi tải lại app, tránh mất form đang gõ dở!
      registerType: 'prompt',
      includeAssets: [
        'favicon.svg',
        'icons/apple-touch-icon.png',
        'icons/icon-192.png',
        'icons/icon-512.png',
      ],
      manifest: {
        name: 'VibeVí — Sổ Cái Thu Chi Cá Nhân',
        short_name: 'VibeVí',
        description:
          'Sổ cái phản chiếu (Shadow Ledger) Local-First chuẩn Sổ cái Kép cho iPhone 13.',
        theme_color: '#000000',
        background_color: '#000000',
        display: 'standalone',
        orientation: 'portrait',
        scope: '/',
        start_url: '/',
        lang: 'vi',
        categories: ['finance', 'productivity', 'lifestyle'],
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
        shortcuts: [
          {
            name: 'Ghi nhanh chi tiêu',
            short_name: 'Ghi nhanh',
            description: 'Mở thẳng bàn phím ghi thu chi dưới 2 giây',
            url: '/?action=quick-add',
            icons: [
              {
                src: '/icons/icon-192.png',
                sizes: '192x192',
                type: 'image/png',
              },
            ],
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});
