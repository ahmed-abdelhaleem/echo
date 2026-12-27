import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accept, isLocal, LIMITS, playLog, route, SESSION, sessionName, shotName, stale } from '../tools/play-log-plugin';
import { FrameWindow, leanDegrees, shotLabel } from '../src/review/measure';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const WEBM = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 9]);

describe('names chosen by the server', () => {
  it('makes session names that match its own pattern and nothing else', () => {
    expect(sessionName(new Date(2026, 11, 23, 8, 4, 9))).toBe('2026-12-23_08-04-09');
    expect(SESSION.test('2026-12-23_08-04-09')).toBe(true);
    expect(SESSION.test('2026-12-23_08-04-09-2')).toBe(true);
    for (const bad of ['..', '../etc', '2026-12-23_08-04-09/..', 'bot', '2026-12-23', '2026-12-23_08-04-09-123', '']) expect(SESSION.test(bad)).toBe(false);
  });

  it('turns any shot label into a short safe word behind its own number', () => {
    expect(shotName(7, 'beat-cafe')).toBe('0007-beat-cafe.jpg');
    expect(shotName(1, '../../etc/passwd')).toBe('0001-etc-passwd.jpg');
    expect(shotName(2, 'A/B\\C:..')).toBe('0002-a-b-c.jpg');
    expect(shotName(3, '')).toBe('0003-shot.jpg');
    expect(shotName(4, 'x'.repeat(200))).toBe(`0004-${'x'.repeat(24)}.jpg`);
    expect(shotLabel('Dead E!')).toBe('dead-e');
  });

  it('routes only known kinds of known-looking sessions', () => {
    expect(route('/start')).toBe('start');
    expect(route('/2026-12-23_08-04-09/shot?label=met')).toEqual({ id: '2026-12-23_08-04-09', kind: 'shot', label: 'met' });
    expect(route('/2026-12-23_08-04-09/passwd')).toBeNull();
    expect(route('/..%2F..%2Fetc/events')).toBeNull();
    expect(route('/../2026-12-23_08-04-09/events')).toEqual({ id: '2026-12-23_08-04-09', kind: 'events', label: '' });
    expect(route('/2026-12-23_08-04-09/events/x')).toBeNull();
  });
});

describe('who may write', () => {
  const h = (extra: Record<string, string>) => ({ host: 'localhost:5180', ...extra });
  it('accepts a page of the same local server', () => {
    expect(isLocal(h({ origin: 'http://localhost:5180' }), '127.0.0.1')).toBe(true);
    expect(isLocal(h({ 'sec-fetch-site': 'same-origin' }), '::1')).toBe(true);
  });
  it('refuses other machines, other sites and bare requests', () => {
    expect(isLocal(h({ origin: 'http://localhost:5180' }), '192.168.1.4')).toBe(false);
    expect(isLocal(h({ origin: 'http://evil.example' }), '127.0.0.1')).toBe(false);
    expect(isLocal(h({ origin: 'http://localhost:5181' }), '127.0.0.1')).toBe(false);
    expect(isLocal(h({ 'sec-fetch-site': 'cross-site' }), '127.0.0.1')).toBe(false);
    expect(isLocal(h({}), '127.0.0.1')).toBe(false);
    expect(isLocal({ host: 'echo.example:5180', origin: 'http://echo.example:5180' }, '127.0.0.1')).toBe(false);
  });
});

describe('what may be written', () => {
  it('checks shapes and limits', () => {
    expect(accept('shot', JPEG, 0, true)).toBeNull();
    expect(accept('shot', Buffer.from('<svg>'), 0, true)).toBe('not a jpeg');
    expect(accept('film', WEBM, 0, true)).toBeNull();
    expect(accept('film', Buffer.from('later chunk'), 0, false)).toBeNull();
    expect(accept('film', Buffer.from('nope'), 0, true)).toBe('not a webm');
    expect(accept('events', Buffer.from('{"a":1}\n{"b":2}\n'), 0, true)).toBeNull();
    expect(accept('track', Buffer.from('{"a":1}\nnot json\n'), 0, true)).toBe('not json lines');
    expect(accept('session', Buffer.from('[1]'), 0, true)).toBe('not an object');
    expect(accept('events', Buffer.alloc(LIMITS.request + 1, 32), 0, true)).toBe('too large');
    expect(accept('shot', JPEG, LIMITS.session - 2, true)).toBe('session full');
  });

  it('only ever names old folders it made itself', () => {
    const names = ['bot', 'notes.txt', '2026-01-01_00-00-00', ...Array.from({ length: 22 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}_10-00-00`)];
    const old = stale(names, (n) => n !== '2026-12-01_10-00-00');
    expect(old).toEqual(['2026-12-02_10-00-00', '2026-01-01_00-00-00']);
    expect(stale(names, () => true, 30)).toEqual([]);
  });
});

describe('the endpoints over real HTTP', () => {
  let dir = '';
  let server: Server;
  let base = '';
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'playlog-'));
    const plugin = playLog(dir) as unknown as { configResolved: (c: unknown) => void; configureServer: (s: unknown) => void };
    plugin.configResolved({ root: dir });
    let mounted: (req: IncomingMessage, res: ServerResponse) => void = () => {};
    plugin.configureServer({ middlewares: { use: (_path: string, fn: typeof mounted) => { mounted = fn; } } });
    // Like connect: the mount path is taken off the URL.
    server = createServer((req, res) => {
      if (!req.url?.startsWith('/__playlog/')) { res.statusCode = 404; res.end(); return; }
      req.url = req.url.slice('/__playlog'.length);
      mounted(req, res);
    });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    base = `http://localhost:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });

  const post = (path: string, body: BodyInit, origin = base) => fetch(base + '/__playlog' + path, { method: 'POST', body, headers: { origin } });

  it('writes a session with server-chosen names, and refuses strangers', async () => {
    // An old folder of the user's that only looks like a session must survive pruning.
    mkdirSync(join(dir, '2000-01-01_00-00-00'));
    writeFileSync(join(dir, '2000-01-01_00-00-00', 'keep.txt'), 'mine');
    const start = await post('/start', JSON.stringify({ screen: { w: 1 } }));
    expect(start.status).toBe(200);
    const { id } = (await start.json()) as { id: string };
    expect(SESSION.test(id)).toBe(true);
    expect((await post(`/${id}/events`, '{"type":"beat"}\n')).status).toBe(200);
    expect((await post(`/${id}/events`, '{"type":"look"}\n')).status).toBe(200);
    const shot = await post(`/${id}/shot?label=../../x`, new Uint8Array(JPEG));
    expect(await shot.json()).toEqual({ name: '0001-x.jpg' });
    expect((await post(`/${id}/film`, new Uint8Array(WEBM))).status).toBe(200);
    expect((await post(`/${id}/shot`, 'not a picture')).status).toBe(400);
    expect((await post(`/${id}/events`, '{}', 'http://evil.example')).status).toBe(403);
    expect((await post('/2001-01-01_00-00-00/events', '{}')).status).toBe(404);
    expect((await fetch(`${base}/__playlog/${id}/events`)).status).toBe(405);
    expect(readFileSync(join(dir, id, 'events.jsonl'), 'utf8')).toBe('{"type":"beat"}\n{"type":"look"}\n');
    expect(readdirSync(join(dir, id, 'shots'))).toEqual(['0001-x.jpg']);
    expect(existsSync(join(dir, '2000-01-01_00-00-00', 'keep.txt'))).toBe(true);
  });

  it('keeps only the newest sessions it made', async () => {
    for (let i = 0; i < 22; i++) {
      const n = `2001-01-${String(i + 1).padStart(2, '0')}_00-00-00`;
      mkdirSync(join(dir, n), { recursive: true });
      writeFileSync(join(dir, n, 'session.json'), '{}');
    }
    await post('/start', '{}');
    const made = readdirSync(dir).filter((n) => SESSION.test(n) && existsSync(join(dir, n, 'session.json')));
    expect(made.length).toBe(LIMITS.keep);
    expect(existsSync(join(dir, '2000-01-01_00-00-00'))).toBe(true);
  });
});

describe('measurements', () => {
  it('measures lean from vertical', () => {
    expect(leanDegrees(0, 1, 0, 0, 1.5, 0)).toBeCloseTo(0, 6);
    expect(leanDegrees(0, 1, 0, 0.5, 1.5, 0)).toBeCloseTo(45, 6);
    expect(leanDegrees(0, 1, 0, 0, 1, 0.5)).toBeCloseTo(90, 6);
    expect(leanDegrees(0, 1, 0, 0, 1, 0)).toBe(0);
  });
  it('summarises a window of frames', () => {
    const w = new FrameWindow(8);
    for (const ms of [16, 17, 16, 50, 16]) if (w.add(ms, 2, 300, 1000)) w.worstAt = [ms, 0];
    const s = w.take()!;
    expect(s).toMatchObject({ n: 5, worst: 50, avg: 23, calls: 300, at: [50, 0] });
    expect(s.p95).toBe(50);
    expect(w.take()).toBeNull();
  });
});
