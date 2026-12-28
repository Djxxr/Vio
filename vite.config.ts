import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

/** Fontsource lists every font twice. Chromium reads only the first, smaller one (woff2). */
const onlyWoff2 = {
  name: 'only-woff2',
  enforce: 'pre' as const,
  transform: (code: string, id: string) =>
    /@fontsource[\\/].*\.css$/.test(id)
      ? { code: code.replace(/,\s*url\([^)]*\.woff\)\s*format\('woff'\)/g, ''), map: null }
      : null,
};

/** The strict policy in index.html is for the built app. The dev server needs inline scripts and its address. */
const devPolicy = {
  name: 'dev-policy',
  apply: 'serve' as const,
  transformIndexHtml: (html: string) =>
    html.replace(/\s*<meta\s+http-equiv="Content-Security-Policy"[^>]*>/, ''),
};

export default defineConfig({
  plugins: [onlyWoff2, devPolicy, react()],
  base: './',
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  build: {
    // The app always runs on its own Chromium (Electron 45), so nothing is translated for older ones.
    target: 'chrome150',
    // Lightning CSS drops backdrop-filter when the -webkit- one stands next to it.
    cssMinify: 'esbuild',
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('motion') || id.includes('framer-motion')) return 'motion';
            if (id.includes('lucide-react')) return 'icons';
            if (id.includes('@dnd-kit')) return 'dnd';
            if (id.includes('react-dom') || id.includes('/react/') || id.endsWith('\\react\\index.js'))
              return 'react';
            return;
          }
          const norm = id.replace(/\\/g, '/');
          if (norm.includes('/src/features/tabs/TabWebview')) return 'feat-tab-webview';
        },
      },
    },
  },
});
