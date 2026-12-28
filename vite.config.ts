import { defineConfig } from 'vite';

export default defineConfig({
  appType: 'mpa', // a missing image must be a 404, not index.html
  // Data in an address of its own is not something the page may load, see src/server/web.ts.
  build: { target: 'es2023', assetsInlineLimit: 0 },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true, // the shard only accepts connections from this address
    proxy: { '/ws': { target: 'ws://127.0.0.1:7770', ws: true }, '/api': 'http://127.0.0.1:7770', '/admin': 'http://127.0.0.1:7770' },
  },
});
