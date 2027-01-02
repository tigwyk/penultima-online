import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

/** Changes with the pieces that people are drawn from, so that no cache pairs an old picture with a new list of places. */
const pieces = createHash('sha256');
for (const file of ['pieces.png', 'pieces.json'].map((name) => new URL(`public/placeholder/player/${name}`, import.meta.url))) {
  if (existsSync(file)) pieces.update(readFileSync(file));
}

export default defineConfig({
  define: { 'import.meta.env.VITE_PIECES': JSON.stringify(pieces.digest('hex').slice(0, 8)) },
  test: { testTimeout: 20_000 }, // some play hundreds of fights, and all of them run side by side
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
