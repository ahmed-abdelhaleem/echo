import { Matrix4, Scene, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Person } from '../src/character/person';
import { Handling, OUT_OF_REACH } from '../src/play/handling';
import { Item } from '../src/play/item';
import { Cancelled, Timeline } from '../src/play/timeline';
import { mug } from '../src/world/models';
import { loadPerson } from './support/body';

const DT = 1 / 60;

/**
 * `item` is set when a reach begins, so the hand can be aimed; the object is in the hand only
 * from contact. A story that asked `hands.item === cup` beside a `receive` began its sip while
 * the giver still held the cup. `held` and `contact()` say when the fingers have closed.
 */
describe('knowing when the fingers have closed', () => {
  let giver: Person;
  let taker: Person;
  beforeAll(async () => { [giver, taker] = await Promise.all([loadPerson('noor', 'f'), loadPerson('town_c', 'm')]); });

  const rig = (): { a: Handling; b: Handling; item: Item; frame(): void } => {
    const time = new Timeline();
    const scene = new Scene();
    giver.place(0, 0, 0);
    taker.place(0, 0.75, Math.PI);
    scene.add(giver.object, taker.object);
    const a = new Handling(giver, time);
    const b = new Handling(taker, time);
    a.reset();
    b.reset();
    const spec = mug();
    spec.object.position.set(-0.07, 0.8, 0.4);
    spec.object.rotation.y = Math.PI;
    scene.add(spec.object);
    scene.updateMatrixWorld(true);
    const frame = (): void => {
      time.update(DT);
      for (const [h, p] of [[a, giver], [b, taker]] as const) { h.beforeBody(DT); p.update(DT); h.afterBody(DT); }
    };
    for (let i = 0; i < 20; i++) frame();
    return { a, b, item: new Item(spec), frame };
  };

  const run = async (frame: () => void, frames: number): Promise<void> => {
    for (let i = 0; i < frames; i++) { frame(); for (let k = 0; k < 8; k++) await Promise.resolve(); }
  };

  it('a pick-up: `item` from the first frame, `held` and `contact()` only once the object is in the hand', async () => {
    const r = rig();
    let done = false;
    let touched: Item | null = null;
    void r.a.contact().then((it) => { touched = it; });
    void r.a.pickUp(r.item).then(() => { done = true; });
    await run(r.frame, 5);
    expect(r.a.item).toBe(r.item);
    expect(r.a.held).toBeNull();
    expect(touched).toBeNull();
    const rest = r.item.object.position.clone();
    let early = 0;
    for (let i = 0; i < 600 && !r.a.held; i++) { await run(r.frame, 1); if (!r.a.held) early = Math.max(early, r.item.object.position.distanceTo(rest)); }
    // Until `held` says so the object has not moved at all.
    expect(early).toBe(0);
    expect(r.a.held).toBe(r.item);
    expect(r.a.holding).toBe(true);
    await run(r.frame, 1);
    expect(touched).toBe(r.item);
    for (let i = 0; i < 600 && !done; i++) await run(r.frame, 1);
    expect(await r.a.contact()).toBe(r.item);
  });

  it('a hand-over: the giver holds until the taker\'s fingers close, and `held` changes hands in that frame', async () => {
    const r = rig();
    let done = false;
    void r.a.pickUp(r.item).then(() => { done = true; });
    for (let i = 0; i < 600 && !done; i++) await run(r.frame, 1);
    let got = false;
    let touched = -1;
    let frames = 0;
    void r.b.contact().then(() => { touched = frames; });
    void r.b.receive(r.a, 'R', r.item.spec.main, r.item.spec.carry).then(() => { got = true; });
    await run(r.frame, 1);
    // The race: `item` already names the taker, a second before the object is his.
    expect(r.b.item).toBe(r.item);
    expect(r.b.held).toBeNull();
    expect(r.a.held).toBe(r.item);
    let both = 0;
    let neither = 0;
    let reaching = 0;
    for (frames = 1; frames < 600 && !got; frames++) {
      await run(r.frame, 1);
      if (r.a.held && r.b.held) both++;
      if (!r.a.held && !r.b.held) neither++;
      if (!r.b.held) reaching++;
    }
    expect(got).toBe(true);
    expect(reaching).toBeGreaterThan(20);
    expect(both).toBe(0);
    expect(neither).toBe(0);
    expect(touched).toBeGreaterThan(20);
    expect(r.b.held).toBe(r.item);
    expect(r.a.held).toBeNull();
    expect(r.a.item).toBeNull();
  });

  it('a taker who is short is met: the giver stretches, and it ends in the palm, not beside the hand', async () => {
    const r = rig();
    let done = false;
    void r.a.pickUp(r.item).then(() => { done = true; });
    for (let i = 0; i < 600 && !done; i++) await run(r.frame, 1);
    // Too far off for the taker alone: the same hand-over without the giver's help misses by centimetres.
    taker.place(0, 1.22, Math.PI);
    await run(r.frame, 20);
    const held = r.item.position(new Vector3());
    let got = false;
    void r.b.receive(r.a, 'R', r.item.spec.main, r.item.spec.carry).then(() => { got = true; });
    let toward = 0;
    for (let i = 0; i < 900 && !got; i++) { await run(r.frame, 1); if (r.a.held) toward = Math.max(toward, r.item.position(new Vector3()).z - held.z); }
    expect(got).toBe(true);
    expect(toward).toBeGreaterThan(0.03);
    expect(r.b.history.at(-1)!.contactError).toBeLessThan(OUT_OF_REACH);
    const palm = new Vector3().setFromMatrixPosition(taker.right.palmWorld(new Matrix4()));
    const grip = new Vector3().setFromMatrixPosition(new Matrix4().multiplyMatrices(r.item.object.matrixWorld, r.item.spec.main.matrix));
    expect(palm.distanceTo(grip)).toBeLessThan(0.01);
  });

  it('`contact()` is refused, not left waiting, when the reach is dropped', async () => {
    const r = rig();
    let failed: unknown = null;
    void r.a.contact().catch((e: unknown) => { failed = e; });
    void r.a.pickUp(r.item).catch(() => {});
    await run(r.frame, 8);
    r.a.reset();
    await run(r.frame, 2);
    expect(failed).toBeInstanceOf(Cancelled);
    expect(r.a.held).toBeNull();
  });
});
