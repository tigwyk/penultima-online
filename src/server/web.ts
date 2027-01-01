import { createReadStream } from 'node:fs';
import { readFile, readdir, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.tmj': 'application/json', '.tsj': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg',
};
const MAX_BODY_BYTES = 4096;
/** A page asks once when it opens, so ten players in one home stay far below this. */
const MAX_REQUESTS = 100;
const REQUESTS_MS = 10_000;

export interface WebOptions {
  host: string;
  port: number;
  /** Where players find the game, such as https://example.com. */
  publicUrl: string;
  /** What `npm run build` made. Null while Vite serves the page. */
  folder: string | null;
  /** Whether a host such as Railway stands in front and says in X-Real-IP who is asking. */
  behindProxy?: boolean;
  /** How many requests that may need the database one address can make in ten seconds. */
  maxRequests?: number;
}

/** Answers a request, or returns false when there is nothing at that path. */
export type Route = (request: IncomingMessage, response: ServerResponse, path: string) => Promise<boolean>;

/** Listens at once, so that the host can ask how it is going, and serves the page. The rest follows with `route`. */
export async function openWeb({ host, port, publicUrl, folder, behindProxy = false, maxRequests = MAX_REQUESTS }: WebOptions) {
  const { origin, protocol } = new URL(publicUrl);
  const secure = protocol === 'https:';
  const requests = new Limit(maxRequests, REQUESTS_MS);
  // Only what was there at the start can be asked for, so no path leads out of the folder.
  const files = new Map<string, string>();
  for (const entry of folder ? await readdir(folder, { recursive: true, withFileTypes: true }) : []) {
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name);
    files.set(encodeURI(file.slice(folder!.length).replaceAll('\\', '/')), file); // as a browser asks for it
  }
  const index = files.get('/index.html');
  if (folder && !index) throw new Error(`There is no page in ${folder}. Make it with: npm run build`);
  const version = index ? /src="(\/assets\/[^"]+\.js)"/.exec(await readFile(index, 'utf8'))?.[1] ?? null : null;

  const web = {
    server: createServer((request, response) => {
      handle(request, response).catch((error: unknown) => {
        console.error('A request failed:', error);
        if (response.headersSent) response.destroy();
        else reply(response, 500, { error: 'failed' });
      });
    }),
    port: 0,
    /** Pages that may talk to this server, as in the Origin header. The two names of this machine count as one. */
    /** Where a request comes from. Everyone in one home network counts as one, also with IPv6. */
    addressOf(request: IncomingMessage): string {
      const real = behindProxy ? request.headers['x-real-ip'] : undefined;
      const address = (typeof real === 'string' && real) || request.socket.remoteAddress || '';
      return address.includes(':') ? address.split(':').slice(0, 4).join(':') : address;
    },
    origins: [...new Set([origin, origin.replace('//localhost', '//127.0.0.1'), origin.replace('//127.0.0.1', '//localhost')])],
    publicUrl: origin,
    secure,
    /** The script of the page this server goes with. A page with another is old. Null when Vite serves it. */
    version,
    state: 'starting' as 'starting' | 'waiting' | 'running' | 'stopping',
    route: null as Route | null,
    async close() {
      web.server.closeAllConnections();
      await new Promise((resolve) => web.server.close(resolve));
    },
  };

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    response.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
      + "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'same-origin');
    if (secure) response.setHeader('Strict-Transport-Security', 'max-age=31536000');
    const path = (request.url ?? '/').split('?')[0]!;
    // Waiting is well: the host must stop the old server before this one can go on.
    if (path === '/health') return reply(response, web.state === 'waiting' || web.state === 'running' ? 200 : 503, { state: web.state });
    // Signing in works at one address only, so whoever comes by another is sent there.
    if (secure && request.method === 'GET' && request.headers.host !== new URL(origin).host && !path.startsWith('/api/')) {
      response.writeHead(302, { Location: origin + request.url }).end();
      return;
    }
    const file = files.get(path === '/' ? '/index.html' : path);
    if (file && (request.method === 'GET' || request.method === 'HEAD')) return send(request, response, path, file);
    if (path.startsWith('/api/') && web.state !== 'running') return reply(response, 503, { error: 'restarting' });
    if (/^\/(api\/|admin)/.test(path) && !requests.allows(web.addressOf(request))) return reply(response, 429, { error: 'tooOften' });
    if (await web.route?.(request, response, path)) return;
    notFound(response);
  }

  web.server.on('upgrade', (_request, socket) => { if (web.state !== 'running') socket.destroy(); });
  await new Promise<void>((resolve, reject) => {
    web.server.once('error', reject);
    web.server.listen(port, host, resolve);
  });
  web.port = (web.server.address() as AddressInfo).port;
  return web;
}
export type Web = Awaited<ReturnType<typeof openWeb>>;

/** The part of a file that a browser asks for, without which Safari plays no music. Null is all of it, also for what is not understood. */
function partOf(range: string | undefined, size: number): { start: number; end: number } | 'none' | null {
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(range ?? '') ?? [];
  if (!from && !to) return null;
  const start = from ? Number(from) : Math.max(0, size - Number(to));
  const end = from && to ? Math.min(Number(to), size - 1) : size - 1;
  if (from && to && Number(to) < start) return null;
  return start < size ? { start, end } : 'none';
}

async function send(request: IncomingMessage, response: ServerResponse, path: string, file: string): Promise<void> {
  const { size } = await stat(file);
  const type = extname(file);
  const part = partOf(request.headers.range, size);
  if (part === 'none') {
    response.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
    return;
  }
  const { start, end } = part ?? { start: 0, end: size - 1 };
  response.writeHead(part ? 206 : 200, {
    'Content-Type': TYPES[type] ?? 'application/octet-stream', 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes',
    ...(part && { 'Content-Range': `bytes ${start}-${end}/${size}` }),
    // Those in assets have a new name whenever they change. An old page would go with an old game.
    'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : type === '.html' ? 'no-store' : 'public, max-age=3600',
  });
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  createReadStream(file, part ?? {}).on('error', () => response.destroy()).pipe(response);
}

export function reply(response: ServerResponse, status: number, body: object): void {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

export function notFound(response: ServerResponse): void {
  reply(response, 404, { error: 'not found' });
}

/** What a page of the game itself sent, or null when it is something else. */
export async function readBody(request: IncomingMessage, origins: string[]): Promise<Record<string, unknown> | null> {
  if (request.method !== 'POST' || !origins.includes(request.headers.origin ?? '')) return null;
  let text = '';
  for await (const chunk of request.setEncoding('utf8')) {
    text += chunk;
    if (text.length > MAX_BODY_BYTES) return null;
  }
  try {
    const body: unknown = JSON.parse(text);
    return typeof body === 'object' && body !== null ? body as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

/** The secret of the session that a request belongs to. */
export function sessionOf(request: IncomingMessage, secure: boolean): string | null {
  const name = `${cookieName(secure)}=`;
  return request.headers.cookie?.split('; ').find((part) => part.startsWith(name))?.slice(name.length) || null;
}

/** Without a secret, the browser forgets the one it has. */
export function setSession(response: ServerResponse, secure: boolean, secret: string | null, ms = 0): void {
  response.setHeader('Set-Cookie', `${cookieName(secure)}=${secret ?? ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${secret ? ms / 1000 : 0}`
    + (secure ? '; Secure' : ''));
}

/** Browsers accept this beginning only from the site itself and over HTTPS. */
function cookieName(secure: boolean): string {
  return `${secure ? '__Host-' : ''}penultima`;
}

/** Counts how often something happens for each key. A restart forgets it. */
export class Limit {
  private readonly times = new Map<string | number, number[]>();
  private readonly most: number;
  private readonly ms: number;

  constructor(most: number, ms: number) {
    this.most = most;
    this.ms = ms;
  }

  /** Whether it may happen once more, which then counts. */
  allows(key: string | number, now = Date.now()): boolean {
    if (this.times.size > 10_000) {
      for (const [old, times] of this.times) if (times.at(-1)! <= now - this.ms) this.times.delete(old);
    }
    const recent = (this.times.get(key) ?? []).filter((time) => time > now - this.ms);
    if (recent.length >= this.most) return false;
    this.times.set(key, [...recent, now]);
    return true;
  }
}
