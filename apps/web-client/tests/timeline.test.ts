import { describe, expect, it } from 'vitest';
import { Cancelled, Timeline } from '../src/play/timeline';

const flush = async (): Promise<void> => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

/** Advance the timeline frame by frame, letting continuations run between frames. */
async function advance(t: Timeline, seconds: number, dt = 1 / 60): Promise<void> {
  for (let s = 0; s < seconds - 1e-9; s += dt) { t.update(dt); await flush(); }
}

describe('Timeline', () => {
  it('ticks with progress from >0 to exactly 1, then resolves', async () => {
    const t = new Timeline();
    const seen: number[] = [];
    let done = false;
    void t.run(0.1, (s) => seen.push(s)).then(() => { done = true; });
    await advance(t, 0.05);
    expect(done).toBe(false);
    await advance(t, 0.06);
    expect(done).toBe(true);
    expect(seen[0]).toBeGreaterThan(0);
    expect(seen[seen.length - 1]).toBe(1);
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeGreaterThan(seen[i - 1]);
  });

  it('runs sequences in order and parallel tasks together', async () => {
    const t = new Timeline();
    const log: string[] = [];
    void (async () => { await t.wait(0.1); log.push('a1'); await t.wait(0.1); log.push('a2'); })();
    void (async () => { await t.wait(0.15); log.push('b'); })();
    await advance(t, 0.4);
    expect(log).toEqual(['a1', 'b', 'a2']);
  });

  it('treats zero and negative lengths as one tiny step', async () => {
    const t = new Timeline();
    let n = 0;
    const p = Promise.all([t.run(0, () => n++), t.run(-1, () => n++)]);
    t.update(1 / 60);
    await p;
    expect(n).toBe(2);
  });

  it('cancel rejects every pending task with Cancelled and leaves nothing running', async () => {
    const t = new Timeline();
    const a = t.run(1);
    const b = t.wait(2);
    const c = t.until(() => false, 5);
    t.update(0.1);
    await flush();
    t.cancel();
    await expect(a).rejects.toBeInstanceOf(Cancelled);
    await expect(b).rejects.toBeInstanceOf(Cancelled);
    await expect(c).rejects.toBeInstanceOf(Cancelled);
    let ticks = 0;
    void t.run(0.05, () => ticks++).catch(() => {});
    t.update(0.1);
    expect(ticks).toBe(1);
  });

  it('a task started from a tick of another survives that frame', async () => {
    const t = new Timeline();
    let inner = false;
    void t.run(0.01, () => { void t.wait(0.05).then(() => { inner = true; }); }).catch(() => {});
    await advance(t, 0.2);
    expect(inner).toBe(true);
  });

  it('until resolves as soon as the test passes', async () => {
    const t = new Timeline();
    let flag = false;
    let done = false;
    void t.until(() => flag, 10).then(() => { done = true; });
    await advance(t, 0.2);
    expect(done).toBe(false);
    flag = true;
    await advance(t, 1 / 15);
    expect(done).toBe(true);
  });

  it('until gives up after its limit', async () => {
    const t = new Timeline();
    let done = false;
    void t.until(() => false, 0.5).then(() => { done = true; });
    await advance(t, 0.45);
    expect(done).toBe(false);
    await advance(t, 0.1);
    expect(done).toBe(true);
  });

  it('until with an already-true test resolves without needing a frame', async () => {
    const t = new Timeline();
    let done = false;
    void t.until(() => true).then(() => { done = true; });
    await flush();
    expect(done).toBe(true);
  });
});
