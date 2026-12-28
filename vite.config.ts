import { defineConfig } from 'vite';

export default defineConfig({
  appType: 'mpa', // a missing image must be a 404, not index.html
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true, // the shard only accepts connections from this address
    proxy: { '/ws': { target: 'ws://127.0.0.1:7770', ws: true } },
  },
});
