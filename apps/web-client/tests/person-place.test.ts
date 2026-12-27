import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { Person, RISE_REACH, type PersonModel, type Seat } from '../src/character/person';
import { loadClips, loadModel } from './support/body';

const DT = 1 / 60;
const h = new Vector3();
const l = new Vector3();
const r = new Vector3();

/** Hips from the midpoint of the ankles, across the ground. */
const gap = (p: Person): number => {
  p.object.updateMatrixWorld(true);
  p.bone('Bip01').getWorldPosition(h);
  p.bone('Bip01_L_Foot').getWorldPosition(l);
  p.bone('Bip01_R_Foot').getWorldPosition(r);
  return Math.hypot(h.x - (l.x + r.x) / 2, h.z - (l.z + r.z) / 2);
};

const chair = (): Seat => ({ hip: new Vector3(0, 0.5, 0.2), yaw: 0, feet: { L: new Vector3(0.1, 0, 0.6), R: new Vector3(-0.1, 0, 0.6) } });

/**
 * A story that puts its people back (`place` home, then `seat = null`) used to glide each
 * seated body from its chair to its home over the getting-up fade, with the hips pinned back
 * toward the chair: women's hips up to 2.5 m from their feet for some 100 frames once a crowd
 * of eight or more was reset in one frame and posed at its slower rates.
 */
describe('placing a seated body', () => {
  let models: Record<'f' | 'm', PersonModel>;
  beforeAll(async () => { models = { f: await loadModel('town_b'), m: await loadModel('town_c') }; });

  const seated = (style: 'f' | 'm'): Person => {
    const p = new Person(models[style], loadClips(), style);
    p.place(0, 0, 0);
    p.seat = chair();
    for (let i = 0; i < 90; i++) p.update(DT);
    expect(p.seated).toBe(1);
    return p;
  };

  for (const style of ['f', 'm'] as const) {
    for (const order of ['place, then stand', 'stand, then place'] as const) {
      it(`${style}: ${order} far away is a move, standing there at once with the hips over the feet`, () => {
        const people = Array.from({ length: 8 }, () => seated(style));
        people.forEach((p, i) => {
          if (order === 'place, then stand') { p.place(30 + i, 5, 1); p.seat = null; } else { p.seat = null; p.place(30 + i, 5, 1); }
        });
        let worst = 0;
        for (let f = 0; f < 120; f++) {
          people.forEach((p, i) => {
            // As the crowd poses those further off: every second or third frame, with the time gone by.
            if (i >= 4 && f % (i >= 6 ? 3 : 2)) return;
            p.update(i >= 4 ? DT * (i >= 6 ? 3 : 2) : DT);
            worst = Math.max(worst, gap(p));
            expect(Math.hypot(p.position.x - (30 + i), p.position.z - 5)).toBeLessThan(1e-9);
          });
        }
        expect(worst).toBeLessThan(0.12);
        for (const p of people) expect(p.seated).toBe(0);
      });
    }
  }

  it('still rises from the seat to a spot within reach, over the fade, as out of a car', () => {
    const p = seated('f');
    p.place(1.05, 0.3, -Math.PI / 2);
    p.seat = null;
    p.update(DT);
    // The first frame is still almost on the seat.
    expect(Math.hypot(p.position.x - 1.05, p.position.z - 0.3)).toBeGreaterThan(0.5);
    expect(RISE_REACH).toBeGreaterThan(Math.hypot(1.05, 0.3 - 0.2));
    for (let i = 0; i < 60; i++) p.update(DT);
    expect(p.seated).toBe(0);
    expect(Math.hypot(p.position.x - 1.05, p.position.z - 0.3)).toBeLessThan(1e-9);
  });

  it('sits down afresh where it was put, when moved while its seat is kept', () => {
    const p = seated('m');
    const seat = p.seat!;
    seat.hip.set(20, 0.5, 0.2);
    for (const s of ['L', 'R'] as const) seat.feet![s].x += 20;
    p.place(20, -0.6, 0);
    p.update(DT);
    expect(p.seated).toBeLessThan(0.1);
    for (let i = 0; i < 60; i++) p.update(DT);
    expect(p.seated).toBe(1);
    expect(p.bone('Bip01').getWorldPosition(h).distanceTo(seat.hip)).toBeLessThan(0.02);
  });
});
