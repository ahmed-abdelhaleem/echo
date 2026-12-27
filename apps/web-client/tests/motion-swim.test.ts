import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { Person } from '../src/character/person';
import { FloatMotion, SWIM, SwimMotion } from '../src/motion/swim';
import type { Water } from '../src/motion/types';
import { WaterBody } from '../src/motion/wade';
import { allFinite, bonePos, DT, mover } from './motion-support';

/** A gentle swell over a bed that shelves from the shore at z = 0 to 2 m deep at z = 10. */
const sea = (reef = false): Water => ({
  surfaceY: (x, z, t) => 0.04 * Math.sin(t * 1.3 + x * 0.4 + z * 0.3),
  depthAt: (_x, z) => Math.min(Math.max(z * 0.2, 0), 2),
  alwaysSwim: reef ? (_x, z) => z > 2 : undefined,
});

/** Still water, to measure heights against. */
const pool: Water = { surfaceY: () => 0, depthAt: () => 3 };

/** Heights of her mouth and an ear, from the head's bone as it sat when she stood. */
function face(person: Person): { mouth: () => number; ear: () => number } {
  const rest = person.bone('Bip01_Head').getWorldQuaternion(new Quaternion()).invert();
  const on = (x: number, y: number, z: number): number => person.bone('Bip01_Head').localToWorld(new Vector3(x, y, z).applyQuaternion(rest)).y;
  return { mouth: () => on(0, 0.025, 0.085), ear: () => on(0.075, 0.06, 0) };
}

describe('SwimMotion', () => {
  it('swims in the water, not on it: hips a hand under, moving ahead, stroking in time', async () => {
    const who = await mover(0, 15);
    const m = new SwimMotion(who, sea());
    const heard: string[] = [];
    m.listen((e) => heard.push(e));
    m.begin();
    let worst = 0;
    const z0 = who.person.position.z;
    for (let i = 0; i < 600; i++) {
      m.steer(0, 1, false, DT);
      who.person.update(DT);
      // The owner's review of the first version: the pelvis rides 0.15 to 0.25 m under, not at the line.
      if (i > 60) worst = Math.max(worst, Math.abs(m.surface() - m.pelvis.y - 0.2));
    }
    expect(worst).toBeLessThan(0.09);
    expect(m.id).toBe('swim');
    // About 0.9 m/s; ten seconds less the start.
    const gone = m.pelvis.z - z0;
    expect(gone).toBeGreaterThan(6);
    expect(gone).toBeLessThan(10.5);
    // A stroke is 2 s, with its long glide: in ten seconds five of each.
    expect(SWIM.cycle).toBe(2);
    const n = (e: string): number => heard.filter((h) => h === e).length;
    expect(n('stroke')).toBeGreaterThanOrEqual(4);
    expect(n('breath')).toBeGreaterThanOrEqual(4);
    expect(n('kick')).toBeGreaterThanOrEqual(4);
    expect(allFinite(who.person)).toBe(true);
  });

  it('left alone she rolls onto her back and floats, and steering rolls her back', async () => {
    const who = await mover(0, 15);
    const m = new SwimMotion(who, sea());
    m.begin();
    for (let i = 0; i < 60; i++) { m.steer(0, 1, false, DT); who.person.update(DT); }
    for (let i = 0; i < 420; i++) { m.steer(0, 0, false, DT); who.person.update(DT); }
    expect(m.id).toBe('float');
    // Face up: the head's forward points at the sky.
    const head = bonePos(who.person, 'Bip01_Head');
    const pelvis = bonePos(who.person, 'Bip01');
    expect(Math.abs(head.y - pelvis.y)).toBeLessThan(0.45);
    for (let i = 0; i < 240; i++) { m.steer(0, 1, false, DT); who.person.update(DT); }
    expect(m.id).toBe('swim');
    expect(allFinite(who.person)).toBe(true);
  });

  it('breathes on the in-sweep and glides with her face in; shoulders awash, hands never out, the spine bending', async () => {
    for (const hurry of [false, true]) {
      const who = await mover(0, 0);
      const f = face(who.person);
      const m = new SwimMotion(who, pool);
      who.person.speed = 0.9;
      m.begin();
      const y = (n: string): number => bonePos(who.person, n).y;
      let out = 0;
      let inWater = 0;
      let frames = 0;
      let shoulderHi = -1;
      let shoulderLo = 1;
      let handHi = -1;
      let pelvisHi = -1;
      let pelvisLo = 1;
      let bendLo = 1;
      let bendHi = -1;
      let heelHi = -1;
      let kneeLo = 180;
      let apart = 0;
      const z0 = { z: 0 };
      for (let i = 0; i < 720; i++) {
        m.steer(0, 1, hurry, DT);
        who.person.update(DT);
        if (i === 240) z0.z = m.pelvis.z;
        if (i < 240) continue;
        frames++;
        if (f.mouth() > 0.02) out++;
        if (f.mouth() < -0.05) inWater++;
        const sh = Math.max(y('Bip01_L_UpperArm'), y('Bip01_R_UpperArm'));
        shoulderHi = Math.max(shoulderHi, sh);
        shoulderLo = Math.min(shoulderLo, sh);
        handHi = Math.max(handHi, y('Bip01_L_Hand'), y('Bip01_R_Hand'));
        pelvisHi = Math.max(pelvisHi, y('Bip01'));
        pelvisLo = Math.min(pelvisLo, y('Bip01'));
        const bend = m.carriage.seat.trunk!.bend;
        bendLo = Math.min(bendLo, bend);
        bendHi = Math.max(bendHi, bend);
        heelHi = Math.max(heelHi, y('Bip01_L_Foot'));
        const a = bonePos(who.person, 'Bip01_L_Thigh');
        const b = bonePos(who.person, 'Bip01_L_Calf');
        const c = bonePos(who.person, 'Bip01_L_Foot');
        kneeLo = Math.min(kneeLo, (a.sub(b).angleTo(c.sub(b)) * 180) / Math.PI);
        apart = Math.max(apart, bonePos(who.person, 'Bip01_L_Foot').distanceTo(bonePos(who.person, 'Bip01_R_Foot')));
      }
      const label = `hurry ${hurry}`;
      // The mouth is out for a breath, a part of each stroke, and under through the glide.
      expect(out / frames, label).toBeGreaterThan(0.08);
      expect(out / frames, label).toBeLessThan(0.35);
      expect(inWater / frames, label).toBeGreaterThan(0.45);
      // Shoulders awash: never riding high and dry, never deep.
      expect(shoulderHi, label).toBeLessThan(0.08);
      expect(shoulderLo, label).toBeGreaterThan(-0.16);
      expect(handHi, label).toBeLessThan(0);
      expect(pelvisHi, label).toBeLessThan(-0.12);
      expect(pelvisLo, label).toBeGreaterThan(-0.28);
      // The back arches up to breathe and lies long again: the spine, not only the pelvis.
      expect(bendHi - bendLo, label).toBeGreaterThan(0.3);
      // Heels come up to the seat under the water, and the kick opens the feet wide.
      expect(kneeLo, label).toBeLessThan(75);
      expect(heelHi, label).toBeLessThan(-0.05);
      expect(apart, label).toBeGreaterThan(0.6);
      const pace = (m.pelvis.z - z0.z) / (480 * DT);
      expect(pace, label).toBeGreaterThan((hurry ? SWIM.hurry : SWIM.speed) - 0.08);
      expect(pace, label).toBeLessThan((hurry ? SWIM.hurry : SWIM.speed) + 0.08);
      expect(allFinite(who.person)).toBe(true);
    }
  });

  it('keeps her head out when she takes it easy', async () => {
    const who = await mover(0, 0);
    const f = face(who.person);
    const m = new SwimMotion(who, pool);
    who.person.speed = 0.9;
    m.begin();
    m.easy = true;
    let low = 1;
    for (let i = 0; i < 600; i++) {
      m.steer(0, 1, false, DT);
      who.person.update(DT);
      if (i > 240) low = Math.min(low, f.mouth());
    }
    expect(low).toBeGreaterThan(0.02);
    // A half-pushed stick does the same, slower.
    const slow = await mover(0, 0);
    const g = face(slow.person);
    const n = new SwimMotion(slow, pool);
    n.begin();
    low = 1;
    for (let i = 0; i < 600; i++) {
      n.steer(0, 0.5, false, DT);
      slow.person.update(DT);
      if (i > 300) low = Math.min(low, g.mouth());
    }
    expect(low).toBeGreaterThan(0.02);
    expect(n.speed).toBeLessThan(SWIM.speed);
  });

  it('stopped, she treads water upright before she lies back; floating, her ears are in and her legs stay up', async () => {
    const who = await mover(0, 0);
    const f = face(who.person);
    const m = new SwimMotion(who, pool);
    who.person.speed = 0.9;
    m.begin();
    for (let i = 0; i < 240; i++) { m.steer(0, 1, false, DT); who.person.update(DT); }
    let trod = 0;
    let mouthLow = 1;
    for (let i = 0; i < 900; i++) {
      m.steer(0, 0, false, DT);
      who.person.update(DT);
      // Once she is up out of her stroke, her mouth stays out: treading, lying back, floating.
      if (m.upright === 1) mouthLow = Math.min(mouthLow, f.mouth());
      if (m.upright === 1 && m.floating === 0) {
        trod++;
        // Upright: head over hips, the water at her neck.
        const head = bonePos(who.person, 'Bip01_Head');
        const pelvis = bonePos(who.person, 'Bip01');
        expect(head.y - pelvis.y).toBeGreaterThan(0.5);
        expect(pelvis.y).toBeLessThan(-0.45);
      }
    }
    // A good second of treading before the roll.
    expect(trod * DT).toBeGreaterThan(1);
    // She never swallows water on the way.
    expect(mouthLow).toBeGreaterThan(0);
    expect(m.floating).toBe(1);
    expect(f.mouth()).toBeGreaterThan(0.02);
    expect(f.ear()).toBeLessThan(0.01);
    expect(f.ear()).toBeGreaterThan(-0.09);
    // Hips up and legs along the surface: nothing sinks 0.3 m.
    for (const n of ['Bip01', 'Bip01_L_Calf', 'Bip01_R_Calf', 'Bip01_L_Foot', 'Bip01_R_Foot']) expect(bonePos(who.person, n).y, n).toBeGreaterThan(-0.2);
    // A push brings her up and over, head out all the way.
    mouthLow = 1;
    for (let i = 0; i < 150; i++) { m.steer(0, 1, false, DT); who.person.update(DT); if (m.floating > 0) mouthLow = Math.min(mouthLow, f.mouth()); }
    expect(mouthLow).toBeGreaterThan(0);
    expect(m.floating).toBe(0);
  });

  it('the salt pool floats her from the start and she cannot sink', async () => {
    const who = await mover(0, 15);
    const m = new FloatMotion(who, sea());
    m.begin();
    for (let i = 0; i < 300; i++) { m.steer(0, i < 150 ? 0 : 1, false, DT); who.person.update(DT); }
    expect(m.id).toBe('float');
    expect(m.pelvis.y).toBeGreaterThan(m.surface() - 0.06);
  });

  it('looking under puts the camera below the water', async () => {
    const who = await mover(0, 15);
    const m = new SwimMotion(who, sea());
    m.begin();
    m.lookUnder(true);
    for (let i = 0; i < 180; i++) { m.steer(0, 1, false, DT); who.person.update(DT); }
    // The rig adds the height to her feet' level; the water line is about hip height.
    expect(m.camera.height).toBeLessThan(who.person.rest.hip - 0.3);
  });

  it('release stands her up walking', async () => {
    const who = await mover(0, 15);
    const m = new SwimMotion(who, sea());
    m.begin();
    for (let i = 0; i < 120; i++) { m.steer(0, 1, false, DT); who.person.update(DT); }
    m.release();
    for (let i = 0; i < 90; i++) who.person.update(DT);
    expect(who.person.seat).toBeNull();
    expect(bonePos(who.person, 'Bip01').y).toBeGreaterThan(who.person.rest.hip - 0.06);
  });
});

describe('a current', () => {
  it('carries her across the water while she treads, floats or swims, and her own pace is unchanged', async () => {
    // Still, pushed by nothing: she goes where the water goes.
    const still = await mover(0, 15);
    const a = new SwimMotion(still, pool);
    a.begin();
    a.drift(0.4, -0.2);
    for (let i = 0; i < 600; i++) { a.steer(0, 0, false, DT); still.person.update(DT); }
    expect(a.pelvis.x).toBeGreaterThan(3.7);
    expect(a.pelvis.x).toBeLessThan(4.3);
    expect(a.pelvis.z - 15).toBeGreaterThan(-2.2);
    expect(a.pelvis.z - 15).toBeLessThan(-1.8);
    expect(a.speed).toBeLessThan(0.05);
    expect(still.person.speed).toBeLessThan(0.05);
    expect(allFinite(still.person)).toBe(true);

    // Swimming straight across a side current: as far ahead as in still water, and carried sideways.
    const run = async (flow: number): Promise<{ x: number; z: number; speed: number }> => {
      const who = await mover(0, 15);
      const m = new SwimMotion(who, pool);
      m.begin();
      m.drift(flow, 0);
      for (let i = 0; i < 600; i++) { m.steer(0, 1, false, DT); who.person.update(DT); }
      return { x: m.pelvis.x, z: m.pelvis.z, speed: m.speed };
    };
    const calm = await run(0);
    const swept = await run(0.3);
    expect(Math.abs(calm.x)).toBeLessThan(0.05);
    expect(swept.x - calm.x).toBeGreaterThan(2.8);
    expect(swept.x - calm.x).toBeLessThan(3.2);
    expect(Math.abs(swept.z - calm.z)).toBeLessThan(0.05);
    expect(swept.speed).toBeCloseTo(calm.speed, 6);
  });

  it('stops when told, ignores a number that is not one, and does not push her through a wall', async () => {
    const who = await mover(0, 15);
    const pier = who.walker.world.box('pier', 3, 15, 1, 8);
    const m = new SwimMotion(who, pool);
    m.begin();
    m.drift(0.5, NaN);
    for (let i = 0; i < 900; i++) { m.steer(0, 0, false, DT); who.person.update(DT); }
    // The pier's near face is at x = 2.5; she is held off it by her own width.
    expect(m.pelvis.x).toBeLessThan(2.45);
    expect(m.pelvis.x).toBeGreaterThan(1.5);
    expect(Math.abs(m.pelvis.z - 15)).toBeLessThan(0.4);
    const x = m.pelvis.x;
    m.drift(0, 0);
    pier.enabled = false;
    for (let i = 0; i < 300; i++) { m.steer(0, 0, false, DT); who.person.update(DT); }
    expect(Math.abs(m.pelvis.x - x)).toBeLessThan(0.1);
  });
});

describe('WaterBody', () => {
  it('wades slower in deeper water, swims when out of her depth and stands again in the shallows', async () => {
    const who = await mover(0, 1);
    const body = new WaterBody(who, sea());
    expect(body.update(DT)).toBeNull();
    expect(who.walker.drag).toBe(1);
    who.person.place(0, 4, 0);
    expect(body.update(DT)).toBeNull();
    expect(who.walker.drag).toBeLessThan(0.9);
    expect(who.walker.drag).toBeGreaterThan(0.5);
    who.person.place(0, 8, 0);
    let m = null;
    for (let i = 0; i < 60 && !m; i++) { m = body.update(DT); who.person.update(DT); }
    expect(m?.id).toBe('swim');
    // Swim back towards the shore until she can stand.
    for (let i = 0; i < 900 && body.motion; i++) { body.swim.steer(0, -1, false, DT); body.update(DT); who.person.update(DT); }
    expect(body.motion).toBeNull();
    expect(who.person.position.z).toBeLessThan(4.8);
    body.release();
    expect(who.walker.drag).toBe(1);
  });

  it('a buoyant body rolls up off its back and stands in the shallows, not at once', async () => {
    const who = await mover(0, 8);
    const body = new WaterBody(who, sea(), { buoyant: true });
    let m = null;
    for (let i = 0; i < 60 && !m; i++) { m = body.update(DT); who.person.update(DT); }
    expect(m?.id).toBe('float');
    // Left alone out of her depth she stays on her back.
    for (let i = 0; i < 120; i++) { body.swim.steer(0, 0, false, DT); body.update(DT); who.person.update(DT); }
    expect(body.swim.floating).toBe(1);
    // Towards the shore until she can stand: the floating share falls over a second, never in one step.
    let rolling = 0;
    let last = 1;
    let jump = 0;
    for (let i = 0; i < 2400 && body.motion; i++) {
      body.swim.steer(0, -1, false, DT);
      body.update(DT);
      who.person.update(DT);
      if (body.motion) {
        jump = Math.max(jump, last - body.swim.floating);
        if (body.swim.floating < 1) rolling += DT;
        last = body.swim.floating;
      }
    }
    expect(body.motion).toBeNull();
    expect(rolling).toBeGreaterThan(0.6);
    expect(jump).toBeLessThan(0.05);
    expect(who.person.position.z).toBeLessThan(4.8);
    expect(allFinite(who.person)).toBe(true);
  });

  it('never stands on the reef, however shallow', async () => {
    const who = await mover(0, 4);
    const body = new WaterBody(who, sea(true));
    const m = body.update(DT);
    expect(m?.id).toBe('swim');
    for (let i = 0; i < 300; i++) { body.swim.steer(0, 0, false, DT); expect(body.update(DT)).not.toBeNull(); who.person.update(DT); }
  });
});
