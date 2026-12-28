import { execSync } from 'node:child_process';
import { cpSync, existsSync, rmSync, writeFileSync } from 'node:fs';

/**
 * Builds the page and gathers in `.deploy/` only what the host needs. The art is not in Git, so this
 * folder is uploaded instead; a list of what to take cannot let settings, keys or raw art slip in.
 */
if (!existsSync('public/placeholder')) throw new Error('The art is missing, see maps/README.md');
execSync('npx vite build', { stdio: 'inherit' });
rmSync('.deploy', { recursive: true, force: true });
for (const path of ['package.json', 'package-lock.json', 'dist', 'maps/world.tmj', 'maps/tiles.tsj', 'migrations', 'src/server', 'src/shared']) {
  cpSync(path, `.deploy/${path}`, { recursive: true, filter: (from) => !from.endsWith('.test.ts') });
}
// Node itself must get the stop signal, or the world is not saved. npm would not pass it on.
writeFileSync('.deploy/Dockerfile', `FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
USER node
CMD ["node", "src/server/main.ts"]
`);
