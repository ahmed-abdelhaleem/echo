/**
 * Dev-server endpoints that write play recordings to apps/web-client/playlogs/<date-time>/.
 * Used by src/review/recorder.ts; read by tools/review-play.mjs.
 *
 * Only for `vite` serve on this machine: requests must come from loopback, from a page of
 * this same server. The client never names a file or a folder; the server picks every name.
 */
import { appendFile, mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { Plugin } from 'vite';

export const LIMITS = { request: 25 * 1024 * 1024, session: 300 * 1024 * 1024, keep: 20, sessionJson: 1024 * 1024 };
/** A session folder made by this plugin: 2026-12-23_18-04-09, or with -2.. when two start in one second. */
export const SESSION = /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(?:-\d{1,2})?$/;
export const KINDS = ['session', 'events', 'track', 'shot', 'film'] as const;
export type Kind = (typeof KINDS)[number];

const pad = (n: number): string => String(n).padStart(2, '0');
export function sessionName(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

/** A label from the client becomes at most 24 of [a-z0-9-]; the number in front is the server's. */
export function shotName(seq: number, label: unknown): string {
  const word = String(label ?? '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'shot';
  return `${String(seq).padStart(4, '0')}-${word}.jpg`;
}

/** Parse /<session>/<kind>; anything else is refused. */
export function route(url: string): { id: string; kind: Kind; label: string } | 'start' | null {
  const u = new URL(url, 'http://x');
  if (u.pathname === '/start') return 'start';
  const m = /^\/([^/]+)\/([a-z]+)$/.exec(u.pathname);
  if (!m || !SESSION.test(m[1]) || !(KINDS as readonly string[]).includes(m[2])) return null;
  return { id: m[1], kind: m[2] as Kind, label: u.searchParams.get('label') ?? '' };
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Loopback socket, a localhost Host, and a browser that says the page is of this same origin. */
export function isLocal(headers: Record<string, string | string[] | undefined>, remote: string | undefined): boolean {
  if (!remote || !LOOPBACK.has(remote)) return false;
  const host = String(headers.host ?? '');
  const hostname = host.replace(/:\d+$/, '');
  if (!LOCAL_HOSTS.has(hostname)) return false;
  const origin = headers.origin === undefined ? undefined : String(headers.origin);
  const site = headers['sec-fetch-site'] === undefined ? undefined : String(headers['sec-fetch-site']);
  if (origin === undefined && site === undefined) return false;
  if (origin !== undefined && origin !== `http://${host}` && origin !== `https://${host}`) return false;
  if (site !== undefined && site !== 'same-origin') return false;
  return true;
}

/** What may be written: a body of the right shape for its kind, within the limits. */
export function accept(kind: Kind, body: Buffer, sessionBytes: number, fresh: boolean): string | null {
  if (body.length > LIMITS.request) return 'too large';
  if (sessionBytes + body.length > LIMITS.session) return 'session full';
  if (kind === 'shot' && !(body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff)) return 'not a jpeg';
  if (kind === 'film' && fresh && !(body[0] === 0x1a && body[1] === 0x45 && body[2] === 0xdf && body[3] === 0xa3)) return 'not a webm';
  if (kind === 'session') {
    if (body.length > LIMITS.sessionJson) return 'too large';
    try { const v: unknown = JSON.parse(body.toString('utf8')); if (!v || typeof v !== 'object' || Array.isArray(v)) return 'not an object'; } catch { return 'not json'; }
  }
  if (kind === 'events' || kind === 'track') {
    for (const line of body.toString('utf8').split('\n')) {
      if (!line) continue;
      try { JSON.parse(line); } catch { return 'not json lines'; }
    }
  }
  return null;
}

/** Folders past the newest `keep` sessions; only folders this plugin made (name and session.json) are ever named. */
export function stale(names: string[], hasSession: (n: string) => boolean, keep = LIMITS.keep): string[] {
  return names.filter((n) => SESSION.test(n) && hasSession(n)).sort().reverse().slice(keep);
}

async function folderBytes(dir: string): Promise<number> {
  let n = 0;
  for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const p = join(dir, e.name);
    n += e.isDirectory() ? await folderBytes(p) : (await stat(p)).size;
  }
  return n;
}

function readBody(req: IncomingMessage, limit: number): Promise<Buffer | null> {
  return new Promise((ok, fail) => {
    const parts: Buffer[] = [];
    let n = 0;
    let over = false;
    req.on('data', (c: Buffer) => { n += c.length; if (n > limit) over = true; else parts.push(c); });
    req.on('end', () => ok(over ? null : Buffer.concat(parts)));
    req.on('error', fail);
  });
}

export function playLog(root?: string): Plugin {
  const bytes = new Map<string, number>();
  const shots = new Map<string, number>();
  let dir = '';
  let queue = Promise.resolve();

  const reply = (res: ServerResponse, code: number, body: unknown): void => {
    res.statusCode = code;
    res.setHeader('content-type', 'application/json');
    res.setHeader('cache-control', 'no-store');
    res.end(JSON.stringify(body));
  };

  const prune = async (): Promise<void> => {
    const names = await readdir(dir).catch(() => [] as string[]);
    for (const n of stale(names, (x) => existsSync(join(dir, x, 'session.json')))) {
      await rm(join(dir, n), { recursive: true, force: true });
      bytes.delete(n);
    }
  };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (req.method !== 'POST') return reply(res, 405, { error: 'POST only' });
    if (!isLocal(req.headers, req.socket.remoteAddress)) return reply(res, 403, { error: 'local pages only' });
    const r = route(req.url ?? '');
    if (!r) return reply(res, 404, { error: 'unknown' });
    const body = await readBody(req, LIMITS.request);
    if (!body) return reply(res, 413, { error: 'too large' });
    if (r === 'start') {
      if (accept('session', body, 0, true)) return reply(res, 400, { error: 'bad session' });
      await mkdir(dir, { recursive: true });
      let id = sessionName(new Date());
      for (let i = 2; existsSync(join(dir, id)) && i < 100; i++) id = `${sessionName(new Date())}-${i}`;
      await mkdir(join(dir, id, 'shots'), { recursive: true });
      await writeFile(join(dir, id, 'session.json'), body);
      bytes.set(id, body.length);
      shots.set(id, 0);
      await prune();
      return reply(res, 200, { id });
    }
    const folder = join(dir, r.id);
    if (!existsSync(join(folder, 'session.json'))) return reply(res, 404, { error: 'no such session' });
    if (!bytes.has(r.id)) bytes.set(r.id, await folderBytes(folder));
    if (r.kind === 'shot' && !shots.has(r.id)) shots.set(r.id, (await readdir(join(folder, 'shots')).catch(() => [])).length);
    const file = r.kind === 'session' ? 'session.json' : r.kind === 'events' ? 'events.jsonl' : r.kind === 'track' ? 'track.jsonl' : r.kind === 'film' ? 'film.webm' : '';
    const why = accept(r.kind, body, bytes.get(r.id)!, r.kind === 'film' && !existsSync(join(folder, file)));
    if (why) return reply(res, why === 'session full' || why === 'too large' ? 413 : 400, { error: why });
    bytes.set(r.id, bytes.get(r.id)! + body.length);
    if (r.kind === 'shot') {
      const seq = shots.get(r.id)! + 1;
      shots.set(r.id, seq);
      const name = shotName(seq, r.label);
      await writeFile(join(folder, 'shots', name), body);
      return reply(res, 200, { name });
    }
    if (r.kind === 'session') await writeFile(join(folder, file), body);
    else await appendFile(join(folder, file), body);
    return reply(res, 200, { ok: true });
  };

  return {
    name: 'echo-play-log',
    apply: 'serve',
    configResolved(c) { dir = root ?? join(c.root, 'playlogs'); },
    configureServer(server) {
      server.middlewares.use('/__playlog', (req, res) => {
        // One write at a time keeps appends in order and session sizes honest.
        queue = queue.then(() => handle(req, res)).catch((e: unknown) => { if (!res.headersSent) reply(res, 500, { error: String((e as Error)?.message ?? e).slice(0, 200) }); });
      });
    },
  };
}
