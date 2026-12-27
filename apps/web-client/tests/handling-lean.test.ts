import { Scene, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Person } from '../src/character/person';
import { Handling } from '../src/play/handling';
import { Item } from '../src/play/item';
import { Timeline } from '../src/play/timeline';
import { Walker, WORK_ROOM, BODY_RADIUS } from '../src/play/walker';
import { CollisionWorld } from '../src/world/collision';
import { palmAt } from '../src/world/build';
import { mug } from '../src/world/models';
import { loadPerson } from './support/body';

const DT = 1 / 60;
const DEG = 180 / Math.PI;

interface Rig { person: Person; time: Timeline; hands: Handling; walker: Walker }

function frame(r: Rig): void {
  r.time.update(DT);
  // As in the game: the walker moves the body (and takes any half step) before the hands.
  r.walker.follow(DT);
  r.hands.beforeBody(DT);
  r.person.update(DT);
  r.hands.afterBody(DT);
}

async function settle<T>(r: Rig, p: Promise<T>, each?: () => void, limit = 60 * 12): Promise<T> {
  let done = false;
  let value: T | undefined;
  let error: unknown = null;
  p.then((v) => { done = true; value = v; }, (e: unknown) => { done = true; error = e; });
  for (let i = 0; i < limit && !done; i++) {
    frame(r);
    each?.();
    for (let k = 0; k < 8; k++) await Promise.resolve();
  }
  if (error) throw error;
  if (!done) throw new Error('never settled');
  return value as T;
}

const pelvis = new Vector3();
const neck = new Vector3();
/** Forward tilt of the back (lower spine to neck) from upright, in degrees, as a side view shows it. */
function torso(person: Person): number {
  person.bone('Bip01_Spine').getWorldPosition(pelvis);
  person.bone('Bip01_Neck').getWorldPosition(neck);
  const up = neck.y - pelvis.y;
  const ahead = (neck.x - pelvis.x) * Math.sin(person.yaw) + (neck.z - pelvis.z) * Math.cos(person.yaw);
  return Math.atan2(ahead, up) * DEG;
}

describe('how far the body bends to handle things', () => {
  let person: Person;
  let upright = 0;
  /** A body at the origin facing +Z; `edge` puts a table front that far ahead of it. */
  const rig = (edge?: number): Rig => {
    const time = new Timeline();
    person.place(0, 0, 0);
    const hands = new Handling(person, time);
    hands.reset();
    const world = new CollisionWorld({ x0: -5, x1: 5, z0: -5, z1: 5 });
    if (edge !== undefined) world.box('table', 0, edge + 0.5, 2, 1, { y1: 0.75 });
    const walker = new Walker(person, world);
    const r = { person, time, hands, walker };
    for (let i = 0; i < 60; i++) frame(r);
    return r;
  };

  beforeAll(async () => {
    person = await loadPerson('noor', 'f');
    const r = rig();
    let sum = 0;
    for (let i = 0; i < 120; i++) { frame(r); sum += torso(person); }
    upright = sum / 120;
  });

  /**
   * Pick a mug up from `height`, `ahead` in front, look at it, put it back. Peak bends in
   * degrees. With `edge` the mug stands on a table whose front is that far ahead of the body.
   */
  async function mugAt(height: number, ahead: number, edge?: number): Promise<{ reach: number; hold: number; back: number; after: number; hips: number; contact: number; bow: number; step: number }> {
    const r = rig(edge);
    const spec = mug();
    spec.object.position.set(-0.08, height, ahead);
    spec.object.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI + 0.1);
    new Scene().add(spec.object);
    const item = new Item(spec);
    const stood = person.bone('Bip01').getWorldPosition(new Vector3()).y;
    let peak = 0;
    let hips = 0;
    let bow = 0;
    const watch = (): void => {
      peak = Math.max(peak, torso(person) - upright);
      bow = Math.max(bow, Math.abs(person.lean) * DEG);
      hips = Math.max(hips, stood - person.bone('Bip01').getWorldPosition(pelvis).y);
    };
    const report = await settle(r, r.hands.pickUp(item), watch);
    const reach = peak;
    peak = 0;
    for (let i = 0; i < 90; i++) { frame(r); watch(); }
    const hold = peak;
    peak = 0;
    if (r.hands.item) await settle(r, r.hands.putDown(), watch);
    const back = peak;
    peak = 0;
    // A body that stepped in has its feet to settle too.
    for (let i = 0; i < 90; i++) frame(r);
    for (let i = 0; i < 30; i++) { frame(r); watch(); }
    return { reach, hold, back, after: peak, hips, contact: report.contactError, bow, step: person.position.z };
  }

  // height, distance ahead, table front (null: open floor), most lean allowed while reaching
  const cases: [number, number, number | null, number][] = [
    [1.5, 0.36, null, 5], [1.3, 0.36, null, 5], [1.1, 0.38, null, 12], [0.95, 0.4, null, 12], [0.83, 0.4, null, 12], [0.75, 0.38, null, 12],
    // Further off on open floor: a half step in, never a deeper bend.
    [1.0, 0.5, null, 12], [0.83, 0.5, null, 12], [0.75, 0.5, null, 12],
    // On a table, 8 cm in from its front, from a stand too far back: the half step stops at
    // the table, and what is left is arm, shoulder and hip, not knees.
    [0.83, 0.44, 0.36, 12], [0.75, 0.44, 0.36, 12], [0.75, 0.5, 0.42, 12],
    // Between 0.45 and 0.7 m the knees give a little and the back more, still standing.
    [0.6, 0.38, null, 30], [0.45, 0.38, null, 40],
  ];
  for (const [height, ahead, edge, most] of cases) {
    it(`reaches a mug at ${height} m, ${ahead} m ahead${edge === null ? '' : ' on a table'}, without bowing or squatting`, async () => {
      const m = await mugAt(height, ahead, edge ?? undefined);
      console.info(`mug ${height}@${ahead}${edge === null ? '' : ' table'}`, Object.entries(m).map(([k, v]) => `${k} ${v.toFixed(k === 'contact' || k === 'hips' || k === 'step' ? 3 : 1)}`).join('  '));
      expect(m.contact).toBeLessThan(0.02);
      expect(m.reach).toBeLessThan(most);
      expect(m.back).toBeLessThan(most);
      // Holding something up to look at it is done upright.
      expect(m.hold).toBeLessThan(4);
      expect(m.after).toBeLessThan(2);
      if (height >= 0.7) {
        // Nothing at or above 0.7 m bows the back past 12 degrees or sinks the hips past 3 cm.
        expect(m.bow).toBeLessThanOrEqual(12);
        expect(m.hips).toBeLessThan(0.03);
      } else {
        // Lower down the knees give, but a body reaching to 0.45 m still stands, it does not squat.
        expect(m.hips).toBeLessThan(height >= 0.6 ? 0.18 : 0.34);
      }
      // A step in is never more than a short one, and never into the table.
      expect(m.step).toBeLessThan(0.21);
      if (edge !== null) expect(edge - m.step).toBeGreaterThan(BODY_RADIUS * WORK_ROOM - 0.005);
    });
  }

  it('keeps upright while a hand rests on a door handle', async () => {
    const r = rig();
    const palm = palmAt(new Vector3(-0.15, 1.0, 0.44), new Vector3(0, 0, 1), new Vector3(1, 0, 0));
    let peak = 0;
    await settle(r, r.hands.reach('R', () => palm, new Vector3(0, 0, -1), 'wrap'), () => { peak = Math.max(peak, torso(person) - upright); });
    for (let i = 0; i < 90; i++) { frame(r); peak = Math.max(peak, torso(person) - upright); }
    const held = torso(person) - upright;
    await settle(r, r.hands.letGo('R', new Vector3(0, 0, -1)));
    console.info('door handle peak', peak.toFixed(1), 'holding', held.toFixed(1));
    expect(peak).toBeLessThan(12);
    expect(held).toBeLessThan(12);
  });

  it('takes things near the floor with bent knees', async () => {
    const r = rig();
    const stood = person.bone('Bip01').getWorldPosition(new Vector3()).y;
    const palm = palmAt(new Vector3(-0.12, 0.2, 0.32), new Vector3(0, 0, 1), new Vector3(0, -1, 0));
    let peak = 0;
    await settle(r, r.hands.reach('R', () => palm, new Vector3(0, 1, 0), 'plate'), () => { peak = Math.max(peak, torso(person) - upright); });
    for (let i = 0; i < 60; i++) frame(r);
    const sink = stood - person.bone('Bip01').getWorldPosition(new Vector3()).y;
    const error = r.hands['error'](person.right, palm) as number;
    await settle(r, r.hands.letGo('R', new Vector3(0, 1, 0)));
    for (let i = 0; i < 90; i++) frame(r);
    // Averaged over a breath, as the upright reference is, so the breathing phase does not count.
    let after = 0;
    for (let i = 0; i < 120; i++) { frame(r); after += (torso(person) - upright) / 120; }
    console.info('floor peak', peak.toFixed(1), 'sink', sink.toFixed(3), 'error', error.toFixed(3), 'after', after.toFixed(1));
    expect(sink).toBeGreaterThan(0.3);
    expect(peak).toBeLessThan(55);
    expect(error).toBeLessThan(0.02);
    expect(after).toBeLessThan(2);
  });
});
