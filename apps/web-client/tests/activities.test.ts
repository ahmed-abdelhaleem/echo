import { describe, expect, it } from 'vitest';
import { countLine, launch, skipsOf, SWEET } from '../src/stories/do-stones';
import { nearestSeat, seatPose, standFor } from '../src/stories/do-sit';
import { SEATS } from '../src/places/town-seats';

describe('skipping stones', () => {
  it('skips most when let go at the sweet spot with a full draw', () => {
    const best = skipsOf(1, SWEET, 2);
    expect(best).toBeGreaterThanOrEqual(5);
    expect(best).toBeLessThanOrEqual(9);
    expect(skipsOf(1, SWEET - 0.25, 2)).toBeLessThan(2);
    expect(skipsOf(1, SWEET + 0.15, 2)).toBeLessThan(best);
    expect(skipsOf(0.3, SWEET, 2)).toBeLessThan(best);
  });
  it('goes right when early and left when late, for a thrower facing south', () => {
    expect(launch(1, SWEET - 0.2, 0).vx).toBeLessThan(0);
    expect(launch(1, SWEET + 0.2, 0).vx).toBeGreaterThan(0);
  });
  it('counts under her breath only now and then', () => {
    expect(countLine(6, 3, 4)).toBe('Five. No. Six.');
    expect(countLine(2, 6, 5)).toBeNull();
  });
});

describe('sitting', () => {
  it('finds the nearest free seat and skips taken ones', () => {
    const a = SEATS.find((s) => s.id === 'prom-5a')!;
    expect(nearestSeat(a.x, a.z - 0.6, () => false)?.id).toBe('prom-5a');
    expect(nearestSeat(a.x, a.z - 0.6, (s) => s.id === 'prom-5a')?.id).toBe('prom-5b');
    expect(nearestSeat(0, -100, () => false)).toBeNull();
  });
  it('puts the pelvis on the seat and the feet in front, standing in front to get up', () => {
    const s = SEATS.find((x) => x.id === 'fountain-wa')!;
    const p = seatPose(s, 'f_sit_chair_idle_relaxed_01');
    expect(p.hip.y).toBeCloseTo(s.y + 0.1, 5);
    const f = standFor(s);
    expect(Math.hypot(f.x - s.x, f.z - s.z)).toBeCloseTo(0.5, 5);
    expect(Math.hypot(p.feet!.L.x - s.x, p.feet!.L.z - s.z)).toBeGreaterThan(0.25);
  });
});

import { GOAL, kick, roll, type Ball } from '../src/stories/do-ball';
import { album, CAMERA_HELP, keep, nearestView } from '../src/stories/do-camera';
import { NOTE_KEYS, noteX, phrase, PIANO_HELP } from '../src/stories/do-piano';
import { SPOTS } from '../src/places/town-plan';

describe('football', () => {
  const run = (b: Ball, seconds: number): Ball => { for (let t = 0; t < seconds; t += 1 / 120) roll(b, 1 / 120, 0.12); return b; };
  it('a kick from in front of the goal ends in the net, at rest and reachable', () => {
    const from = { x: GOAL.x, z: GOAL.z - 9 };
    const b: Ball = { x: from.x, y: 0.23, z: from.z, ...kick(from, 0, 3), spinX: 0, spinZ: 0 };
    run(b, 8);
    expect(b.z).toBeGreaterThan(GOAL.z);
    expect(b.z).toBeLessThan(GOAL.z + GOAL.depth);
    expect(Math.hypot(b.vx, b.vz)).toBe(0);
  });
  it('never leaves the park however hard it goes', () => {
    const b = run({ x: -10, y: 0.3, z: 20, vx: -30, vy: 2, vz: -30, spinX: 0, spinZ: 0 }, 20);
    expect(b.x).toBeGreaterThan(-54.1);
    expect(b.z).toBeGreaterThan(10.5);
  });
});

describe('camera and piano', () => {
  it('keeps at most twelve pictures, the newest', () => {
    const list: string[] = [];
    for (let i = 0; i < 15; i++) keep(list, `p${i}`);
    expect(list.length).toBe(12);
    expect(list[0]).toBe('p3');
    expect(album()).toEqual([]);
  });
  it('offers pictures only at the beautiful places', () => {
    expect(nearestView(SPOTS.pierHead.x, SPOTS.pierHead.z)?.id).toBe('pier');
    expect(nearestView(SPOTS.home.x, SPOTS.home.z)).toBeNull();
  });
  it('leaves F free to stop, and puts the keys in the hint line for every device', () => {
    expect(NOTE_KEYS.KeyF).toBeUndefined();
    expect(NOTE_KEYS.KeyR).toBe(5);
    for (let n = 1; n <= 8; n++) expect(NOTE_KEYS[`Digit${n}`]).toBe(n);
    for (const help of [CAMERA_HELP, PIANO_HELP]) for (const [, text] of Object.values(help)) expect(text).toMatch(/puts? it away|get up|gets up/i);
  });
  it('plays eight notes left to right and short phrases inside the range', () => {
    expect(new Set(Object.values(NOTE_KEYS)).size).toBe(8);
    for (let n = 1; n < 8; n++) expect(noteX(n + 1)).toBeGreaterThan(noteX(n));
    for (let n = 1; n <= 8; n++) for (const m of phrase(n)) { expect(m).toBeGreaterThanOrEqual(1); expect(m).toBeLessThanOrEqual(8); }
  });
});

import { bump, ease } from '../src/stories/do-body';
import { aimScope, SCOPE, SCOPE_SECONDS, SCOPE_TILT, SCOPE_TURN } from '../src/stories/do-scope';
import { FEED } from '../src/stories/do-birds';
import { PIER_HEAD } from '../src/places/town-plan';

describe('throwing and kicking bodies', () => {
  it('eases from 0 to 1 and bumps up and back down inside its window only', () => {
    expect(ease(-1, 0, 1)).toBe(0);
    expect(ease(0.5, 0, 1)).toBeCloseTo(0.5, 6);
    expect(ease(2, 0, 1)).toBe(1);
    expect(bump(0.5, 0, 1)).toBeCloseTo(1, 6);
    expect(bump(0, 0, 1)).toBe(0);
    expect(bump(1.2, 0, 1)).toBe(0);
    expect(bump(0.25, 0, 1)).toBeCloseTo(0.5, 6);
  });
});

describe('the pier telescope', () => {
  it('stands on the pier head and runs for forty seconds a coin', () => {
    expect(SCOPE.x).toBeGreaterThan(PIER_HEAD.x0 + 0.5);
    expect(SCOPE.x).toBeLessThan(PIER_HEAD.x1 - 0.5);
    expect(SCOPE.z).toBeLessThan(PIER_HEAD.z1);
    expect(SCOPE.z - 0.62).toBeGreaterThan(PIER_HEAD.z0);
    expect(SCOPE_SECONDS).toBe(40);
  });
  it('turns only as far as its yoke allows', () => {
    const aim = { yaw: 0, pitch: 0 };
    aimScope(aim, 5, 1);
    expect(aim).toEqual({ yaw: SCOPE_TURN, pitch: SCOPE_TILT.up });
    aimScope(aim, -5, -1);
    expect(aim).toEqual({ yaw: -SCOPE_TURN, pitch: SCOPE_TILT.down });
    aimScope(aim, 0.2, 0.1);
    expect(aim).toEqual({ yaw: 0.2, pitch: 0.1 });
  });
});

describe('feeding the birds', () => {
  it('has pigeons on the square and gulls on the promenade', () => {
    expect(FEED.pigeons.x).toBeGreaterThan(3);
    expect(FEED.pigeons.z).toBeGreaterThan(10.5);
    expect(FEED.pigeons.z).toBeLessThan(41.5);
    expect(FEED.gulls.z).toBeGreaterThan(54.5);
    expect(FEED.gulls.z).toBeLessThan(62);
    expect(FEED.gulls.size).toBeGreaterThan(FEED.pigeons.size);
  });
});

describe('pictures', () => {
  it('asks for a picture at each of the four places and nowhere between', () => {
    for (const id of ['viewpoint', 'pier', 'lighthouse', 'fountain'] as const) {
      const v = [SPOTS.viewpoint, SPOTS.pierHead, { x: SPOTS.lighthouseCarPark.x + 3, z: SPOTS.lighthouseCarPark.z + 8 }, SPOTS.fountain][['viewpoint', 'pier', 'lighthouse', 'fountain'].indexOf(id)];
      expect(nearestView(v.x + 1, v.z)?.id).toBe(id);
    }
    expect(nearestView(-60, -8)).toBeNull();
  });
});
