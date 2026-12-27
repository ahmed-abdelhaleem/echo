import { Group, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { MotionListener } from '../src/motion/types';
import { Hearing } from '../src/play/hearing';

/** A motion's events by hand, as `SwimMotion` and `SkateMotion` give them. */
class Events {
  readonly fns = new Set<MotionListener>();
  listen(fn: MotionListener): () => void { this.fns.add(fn); return () => { this.fns.delete(fn); }; }
  fire(e: Parameters<MotionListener>[0], s = 1): void { for (const f of this.fns) f(e, s); }
}

describe('Hearing', () => {
  it('plays a motion\'s events at the body once connected, and stops with the motion', () => {
    const heard: string[] = [];
    const h = new Hearing();
    const swim = new Events();
    const body = new Vector3(1, 0, 2);
    h.motion(swim, () => body);
    swim.fire('stroke');
    // Not connected yet: nothing plays, nothing fails.
    expect(heard).toEqual([]);
    h.connect((name, at) => heard.push(`${name}@${at!.x},${at!.z}`));
    swim.fire('stroke');
    swim.fire('breath');
    // The same motion again is not a second listener.
    h.motion(swim, () => body);
    swim.fire('kick');
    expect(heard).toEqual(['stroke@1,2', 'breath@1,2', 'swim-kick@1,2']);
    const skate = new Events();
    h.motion(skate, () => body);
    expect(swim.fns.size).toBe(0);
    skate.fire('push');
    // Walking (no events) lets go.
    h.motion({ id: 'walk' }, () => body);
    skate.fire('fall');
    expect(skate.fns.size).toBe(0);
    expect(heard.slice(3)).toEqual(['blade-push@1,2']);
  });

  it('hears a donkey\'s firm footfalls where they land, keeping any listener it had', () => {
    const heard: string[] = [];
    const mine: number[] = [];
    const h = new Hearing();
    h.connect((name, at) => heard.push(`${name}@${at!.x}`));
    const donkey = { onStep: ((_leg: never, _at: Vector3, s: number) => { mine.push(s); }) as ((leg: never, at: Vector3, strength: number) => void) | null };
    const before = donkey.onStep;
    h.donkey(donkey);
    donkey.onStep!(undefined as never, new Vector3(3, 0, 0), 0.8);
    donkey.onStep!(undefined as never, new Vector3(4, 0, 0), 0.2);
    expect(heard).toEqual(['hoof@3']);
    expect(mine).toEqual([0.8, 0.2]);
    h.dispose();
    expect(donkey.onStep).toBe(before);
  });

  it('creaks a cart by the ground it covers, the same every run, not for a jump back to its start', () => {
    const run = (): number[] => {
      const heard: number[] = [];
      const h = new Hearing();
      h.connect((name, at) => { expect(name).toBe('cart-creak'); heard.push(+at!.z.toFixed(2)); });
      const cart = { object: new Group() };
      h.cart(cart);
      for (let i = 0; i < 300; i++) { cart.object.position.z += 0.05; cart.object.updateMatrixWorld(); h.update(); }
      cart.object.position.z = 0;
      cart.object.updateMatrixWorld();
      h.update();
      h.reset();
      return heard;
    };
    const a = run();
    // 15 m at 1.1 to 1.9 m a creak.
    expect(a.length).toBeGreaterThanOrEqual(8);
    expect(a.length).toBeLessThanOrEqual(13);
    expect(run()).toEqual(a);
    const gaps = a.slice(1).map((z, i) => z - a[i]);
    expect(new Set(gaps.map((g) => g.toFixed(1))).size).toBeGreaterThan(1);
  });

  it('is silent once disconnected and lets everything go on dispose', () => {
    const heard: string[] = [];
    const h = new Hearing();
    const swim = new Events();
    h.connect((name) => heard.push(name));
    h.motion(swim, () => new Vector3());
    h.connect(null);
    swim.fire('stroke');
    expect(heard).toEqual([]);
    h.dispose();
    expect(swim.fns.size).toBe(0);
  });
});
