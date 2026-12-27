import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { Person } from '../src/character/person';
import { IceBody, MAT_DRAG, SKATE, SkateMotion } from '../src/motion/skate';
import type { Ice } from '../src/motion/types';
import { allFinite, bonePos, DT, mover } from './motion-support';

const open = (half = 60): Ice => ({
  onIce: () => true,
  boards: { resolve: (p, r) => { p.x = Math.min(Math.max(p.x, -half + r), half - r); p.z = Math.min(Math.max(p.z, -half + r), half - r); } },
});

/** The angle at a knee, degrees: 180 is a straight leg. */
function knee(person: Person, side: 'L' | 'R'): number {
  const a = bonePos(person, `Bip01_${side}_Thigh`);
  const b = bonePos(person, `Bip01_${side}_Calf`);
  const c = bonePos(person, `Bip01_${side}_Foot`);
  return (a.sub(b).angleTo(c.sub(b)) * 180) / Math.PI;
}

describe('SkateMotion', () => {
  it('a blade bearing weight moves only along itself, and she gets up to speed', async () => {
    for (const hurry of [false, true]) {
      const who = await mover(0, -40);
      const m = new SkateMotion(who, open());
      m.begin();
      m.sure = 1;
      const prev = { L: new Vector3(), R: new Vector3() };
      const at = new Vector3();
      let worst = 0;
      for (let i = 0; i < 420; i++) {
        m.steer(0, 1, hurry, DT);
        who.person.update(DT);
        for (const side of ['L', 'R'] as const) {
          bonePos(who.person, `Bip01_${side}_Foot`, at);
          const b = m.blades[side];
          // After the first second's blend in, and not on the frame a foot lands.
          if (i > 60 && (b.role === 'glide' || b.role === 'push') && b.time > 0.05) {
            const across = Math.abs((at.x - prev[side].x) * Math.cos(b.yaw) - (at.z - prev[side].z) * Math.sin(b.yaw)) / DT;
            worst = Math.max(worst, across);
          }
          prev[side].copy(at);
        }
      }
      expect(worst, `slip, hurry ${hurry}`).toBeLessThan(0.02);
      expect(m.speed, `speed, hurry ${hurry}`).toBeGreaterThan(hurry ? 5.0 : 3.5);
      expect(allFinite(who.person)).toBe(true);
    }
  });

  it('skates at the designed pace: 3.8 m/s, 5.5 hurried', async () => {
    for (const hurry of [false, true]) {
      const who = await mover(0, -70);
      const m = new SkateMotion(who, open(400));
      m.begin();
      m.sure = 1;
      let from = 0;
      for (let i = 0; i < 1080; i++) {
        m.steer(0, 1, hurry, DT);
        who.person.update(DT);
        if (i === 479) from = m.spot.z;
      }
      const pace = (m.spot.z - from) / (600 * DT);
      const want = hurry ? SKATE.hurry : SKATE.speed;
      expect(pace, `hurry ${hurry}`).toBeGreaterThan(want - 0.15);
      expect(pace, `hurry ${hurry}`).toBeLessThan(want + 0.15);
    }
  });

  it('strokes: all her weight on one bent leg, the other out and back to nearly straight, hips and shoulders across', async () => {
    const who = await mover(0, -70);
    const m = new SkateMotion(who, open(400));
    m.begin();
    m.sure = 1;
    let one = 0;
    let frames = 0;
    const far = { L: 0, R: 0 };
    const straight = { L: 0, R: 0 };
    const bent = { L: 180, R: 180 };
    let left = 0;
    let right = 0;
    let chestLeft = 0;
    let chestRight = 0;
    let armL = 0;
    let armR = 0;
    for (let i = 0; i < 780; i++) {
      m.steer(0, 1, false, DT);
      who.person.update(DT);
      if (i < 420) continue;
      frames++;
      const roles = [m.blades.L.role, m.blades.R.role];
      if (roles.includes('air')) one++;
      for (const side of ['L', 'R'] as const) {
        const foot = bonePos(who.person, `Bip01_${side}_Foot`);
        const b = m.blades[side];
        // How far behind and out from the hips the foot gets, and how straight the leg.
        far[side] = Math.max(far[side], Math.hypot(foot.x - m.pelvis.x, foot.z - m.pelvis.z));
        if (b.role !== 'glide') straight[side] = Math.max(straight[side], knee(who.person, side));
        if (b.role === 'glide' && m.blades[side === 'L' ? 'R' : 'L'].role === 'push') bent[side] = Math.min(bent[side], knee(who.person, side));
      }
      // Heading is +z, so her left is +x.
      left = Math.max(left, m.pelvis.x - m.spot.x);
      right = Math.min(right, m.pelvis.x - m.spot.x);
      const chest = bonePos(who.person, 'Bip01_Neck').x - m.spot.x;
      chestLeft = Math.max(chestLeft, chest);
      chestRight = Math.min(chestRight, chest);
      armL = Math.max(armL, bonePos(who.person, 'Bip01_L_Hand').z - m.pelvis.z);
      armR = Math.max(armR, bonePos(who.person, 'Bip01_R_Hand').z - m.pelvis.z);
    }
    // Most of the time she is on one foot: the long quiet glide.
    expect(one / frames).toBeGreaterThan(0.5);
    for (const side of ['L', 'R'] as const) {
      expect(far[side], side).toBeGreaterThan(0.5);
      expect(straight[side], side).toBeGreaterThan(160);
      expect(bent[side], side).toBeLessThan(125);
      expect(bent[side], side).toBeGreaterThan(95);
    }
    // Hips travel a hand's breadth each way over the gliding foot, and the shoulders go with them.
    expect(left).toBeGreaterThan(0.08);
    expect(right).toBeLessThan(-0.08);
    expect(chestLeft - chestRight).toBeGreaterThan(0.2);
    // Each arm comes well forward of the hips in its turn.
    expect(armL).toBeGreaterThan(0.3);
    expect(armR).toBeGreaterThan(0.3);
    expect(allFinite(who.person)).toBe(true);
  });

  it('letting go, she stands up out of the stroke and glides on two feet', async () => {
    const who = await mover(0, -70);
    const m = new SkateMotion(who, open(400));
    m.begin();
    m.sure = 1;
    for (let i = 0; i < 300; i++) { m.steer(0, 1, false, DT); who.person.update(DT); }
    const fast = m.speed;
    for (let i = 0; i < 240; i++) { m.steer(0, 0, false, DT); who.person.update(DT); }
    expect(m.effort).toBeLessThan(0.05);
    expect(m.blades.L.role).toBe('glide');
    expect(m.blades.R.role).toBe('glide');
    // Upright and easy: legs nearly straight, hips barely under standing height, feet side by side.
    expect(knee(who.person, 'L')).toBeGreaterThan(150);
    expect(knee(who.person, 'R')).toBeGreaterThan(150);
    expect(m.pelvis.y).toBeGreaterThan(who.person.rest.hip - 0.035);
    const l = bonePos(who.person, 'Bip01_L_Foot');
    const r = bonePos(who.person, 'Bip01_R_Foot');
    expect(Math.abs(l.x - r.x)).toBeGreaterThan(0.15);
    expect(Math.abs(l.x - r.x)).toBeLessThan(0.3);
    expect(Math.abs(l.z - r.z)).toBeLessThan(0.12);
    // And she is still going: a glide loses 0.18 m/s each second.
    expect(m.speed).toBeGreaterThan(fast - 1);
    expect(m.speed).toBeLessThan(fast - 0.5);
  });

  it('leans her whole body into a turn, and the blades still only run along themselves', async () => {
    const who = await mover(0, 0);
    const m = new SkateMotion(who, open(400));
    m.begin();
    m.sure = 1;
    const prev = { L: new Vector3(), R: new Vector3() };
    const at = new Vector3();
    let worst = 0;
    let lean = 0;
    for (let i = 0; i < 720; i++) {
      const h = m.heading;
      // Straight for four seconds, then the stick held to her left: a circle.
      const turn = i > 240 ? 0.9 : 0;
      m.steer(Math.sin(h + turn), Math.cos(h + turn), false, DT);
      who.person.update(DT);
      for (const side of ['L', 'R'] as const) {
        bonePos(who.person, `Bip01_${side}_Foot`, at);
        const b = m.blades[side];
        if (i > 300 && (b.role === 'glide' || b.role === 'push') && b.time > 0.05) worst = Math.max(worst, Math.abs((at.x - prev[side].x) * Math.cos(b.yaw) - (at.z - prev[side].z) * Math.sin(b.yaw)) / DT);
        prev[side].copy(at);
      }
      if (i > 420) {
        // How far the head is inside the feet's path, to her left.
        const head = bonePos(who.person, 'Bip01_Head');
        lean += ((head.x - m.spot.x) * Math.cos(m.heading) - (head.z - m.spot.z) * Math.sin(m.heading)) / 300;
      }
    }
    expect(worst).toBeLessThan(0.02);
    expect(lean).toBeGreaterThan(0.25);
    expect(m.speed).toBeGreaterThan(3);
  });

  it('feet stay on the ice and the pelvis stays crouched while skating', async () => {
    const who = await mover(0, -40);
    const m = new SkateMotion(who, open());
    m.begin();
    m.sure = 1;
    let lowFoot = Infinity;
    let pelvisHi = 0;
    for (let i = 0; i < 300; i++) {
      m.steer(0, 1, false, DT);
      who.person.update(DT);
      if (i < 60) continue;
      const l = bonePos(who.person, 'Bip01_L_Foot').y;
      const r = bonePos(who.person, 'Bip01_R_Foot').y;
      lowFoot = Math.min(lowFoot, Math.min(l, r));
      pelvisHi = Math.max(pelvisHi, m.pelvis.y);
    }
    // One foot always down at ankle height (about 0.1 m) plus the blade.
    expect(lowFoot).toBeGreaterThan(0.05);
    expect(lowFoot).toBeLessThan(0.16);
    expect(pelvisHi).toBeLessThan(who.person.rest.hip);
  });

  it('pulling back slows her to a stop in a snowplough, then the same pull starts her that way', async () => {
    const who = await mover(0, -40);
    const m = new SkateMotion(who, open());
    m.begin();
    m.sure = 1;
    for (let i = 0; i < 240; i++) { m.steer(0, 1, false, DT); who.person.update(DT); }
    const before = m.speed;
    let stopped = -1;
    let ploughed = false;
    for (let i = 0; i < 360; i++) {
      m.steer(0, -1, false, DT);
      who.person.update(DT);
      ploughed ||= m.state === 'stop' && m.blades.L.role === 'plough';
      if (stopped < 0 && m.speed < 0.15) stopped = i * DT;
    }
    expect(before).toBeGreaterThan(2);
    expect(ploughed).toBe(true);
    expect(stopped).toBeGreaterThan(0);
    expect(stopped).toBeLessThan(2);
    // Six seconds on she has turned round and skates the way she pulled.
    expect(Math.cos(m.heading)).toBeLessThan(-0.5);
  });

  it('stopped, she brings her feet back under her rather than standing astride', async () => {
    const who = await mover(0, -40);
    const m = new SkateMotion(who, open());
    m.begin();
    m.sure = 1;
    for (let i = 0; i < 240; i++) { m.steer(0, 1, false, DT); who.person.update(DT); }
    let wide = 0;
    for (let i = 0; i < 360; i++) {
      const stopping = m.speed > 0.1 && i < 200;
      m.steer(0, stopping ? -1 : 0, false, DT);
      who.person.update(DT);
      if (m.state === 'stop') wide = Math.max(wide, bonePos(who.person, 'Bip01_L_Foot').distanceTo(bonePos(who.person, 'Bip01_R_Foot')));
    }
    // The plough is wide; afterwards the feet are a hip's width apart again.
    expect(wide).toBeGreaterThan(0.45);
    expect(m.speed).toBeLessThan(0.1);
    expect(bonePos(who.person, 'Bip01_L_Foot').distanceTo(bonePos(who.person, 'Bip01_R_Foot'))).toBeLessThan(0.3);
    expect(knee(who.person, 'L')).toBeGreaterThan(150);
  });

  it('hitting the boards faster than 3.5 m/s sits her down, and she gets up again', async () => {
    const who = await mover(0, 0);
    const m = new SkateMotion(who, open(20));
    const heard: string[] = [];
    m.listen((e) => heard.push(e));
    m.begin();
    m.sure = 1;
    let fell = false;
    for (let i = 0; i < 1200 && !fell; i++) { m.steer(0, 1, true, DT); who.person.update(DT); fell = m.state === 'fall'; }
    expect(fell).toBe(true);
    expect(heard).toContain('fall');
    let sat = 1;
    for (let i = 0; i < 600 && m.state === 'fall'; i++) {
      m.steer(0, 0, false, DT);
      who.person.update(DT);
      sat = Math.min(sat, m.pelvis.y);
      // Sitting, her feet are out in front of her on the ice, not through the boards at z = 20.
      if (m.pelvis.y < 0.3) expect(Math.max(bonePos(who.person, 'Bip01_L_Toe0').z, bonePos(who.person, 'Bip01_R_Toe0').z)).toBeLessThan(20);
    }
    expect(sat).toBeLessThan(0.3);
    expect(m.state).toBe('skate');
    expect(allFinite(who.person)).toBe(true);
    // Up again and still facing the boards with the stick held at them, she stands; she does not stroke on the spot.
    for (let i = 0; i < 120; i++) { m.steer(0, 1, false, DT); who.person.update(DT); }
    const phase = m.phase;
    for (let i = 0; i < 120; i++) { m.steer(0, 1, false, DT); who.person.update(DT); }
    expect(m.phase).toBe(phase);
    expect(m.speed).toBeLessThan(0.2);
  });

  it('release gives the body back standing', async () => {
    const who = await mover(0, -40);
    const m = new SkateMotion(who, open());
    m.begin();
    for (let i = 0; i < 120; i++) { m.steer(0, 1, false, DT); who.person.update(DT); }
    m.release();
    for (let i = 0; i < 90; i++) who.person.update(DT);
    expect(who.person.seat).toBeNull();
    expect(bonePos(who.person, 'Bip01').y).toBeGreaterThan(who.person.rest.hip - 0.06);
  });
});

describe('IceBody', () => {
  it('walks slowly on the mats, skates on the ice, and steps off through a gap', async () => {
    const who = await mover(0, -3);
    // Ice for z > 0, mats from -2 to 0; no boards along +x, so she can leave that way.
    const ice: Ice = { onIce: (x, z) => z > 0 && x < 5, onMat: (_x, z) => z > -2 && z <= 0, boards: { resolve: () => {} } };
    const body = new IceBody(who, ice);
    expect(body.update(DT)).toBeNull();
    expect(who.walker.drag).toBe(1);
    who.person.place(0, -1, 0);
    expect(body.update(DT)).toBeNull();
    expect(who.walker.drag).toBe(MAT_DRAG);
    who.person.place(0, 1, 0);
    const m = body.update(DT);
    expect(m?.id).toBe('skate');
    expect(who.walker.drag).toBe(1);
    // Skate out sideways past x = 5.
    for (let i = 0; i < 900 && body.motion; i++) { m!.steer(1, 0, false, DT); body.update(DT); who.person.update(DT); }
    expect(body.motion).toBeNull();
    expect(who.person.seat).toBeNull();
    expect(who.person.position.x).toBeGreaterThan(4.5);
  });
});
