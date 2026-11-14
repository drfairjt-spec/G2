import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          // Long-lived vendor chunks: app changes don't bust the React or chart caches.
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return undefined;
            if (/[\/](recharts|d3-[^\/]+|d3|victory-vendor|internmap)[\/]/.test(id)) return 'charts';
            if (/[\/](react-markdown|remark-[^\/]+|micromark[^\/]*|mdast-[^\/]+|unified|hast-[^\/]+)[\/]/.test(id)) return 'markdown';
            if (/[\/](react|react-dom|scheduler)[\/]/.test(id)) return 'react';
            return undefined;
          },
        },
      },
    },
    server: {
      // Set DISABLE_HMR=true to turn off hot reload and file watching (e.g. in a
      // container where watching is expensive).
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
