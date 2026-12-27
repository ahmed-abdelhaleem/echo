import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { angleTo } from '../src/character/clips';
import { Carriage, measure } from '../src/motion/carriage';
import { allFinite, bonePos, DT, mover } from './motion-support';

/** A carried seat: the hip goes where it is told, tipped, with both feet on their goals. */
describe('Person carried by a Seat', () => {
  it('puts the pelvis on the seat point and the ankles on their goals', async () => {
    const { person } = await mover();
    const c = new Carriage(person, measure(person), 0.2);
    person.seat = c.seat;
    c.orient(0.3, 0.8, -0.2, 0.7, 0, 0);
    c.foot('L', 0.12, -0.68, 0.1, [0, 0.2, 1], 0);
    c.foot('R', 0.12, -0.68, -0.05, [0, 0.2, 1], 0);
    for (let i = 0; i < 60; i++) person.update(DT);
    expect(bonePos(person, 'Bip01').distanceTo(c.seat.hip)).toBeLessThan(0.01);
    expect(bonePos(person, 'Bip01_L_Foot').distanceTo(c.seat.feet!.L)).toBeLessThan(0.01);
    expect(bonePos(person, 'Bip01_R_Foot').distanceTo(c.seat.feet!.R)).toBeLessThan(0.01);
    expect(allFinite(person)).toBe(true);
  });

  it('tipping forward carries the head forward and down; tipping onto the back lays it level', async () => {
    const { person } = await mover();
    const c = new Carriage(person, measure(person), 0.2);
    person.seat = c.seat;
    const head = (pitch: number): Vector3 => {
      c.orient(0, 0.75, 0, 0, pitch, 0);
      c.foot('L', 0.1, -0.6, 0.1, [0, 0.3, 1], 0);
      c.foot('R', 0.1, -0.6, 0.1, [0, 0.3, 1], 0);
      for (let i = 0; i < 30; i++) person.update(DT);
      return bonePos(person, 'Bip01_Head').sub(bonePos(person, 'Bip01'));
    };
    const up = head(0);
    const forward = head(0.6);
    const back = head(-Math.PI / 2);
    expect(forward.z).toBeGreaterThan(up.z + 0.2);
    expect(forward.y).toBeLessThan(up.y - 0.05);
    // On her back the head lies behind the pelvis, at about its height.
    expect(back.z).toBeLessThan(-0.4);
    expect(Math.abs(back.y)).toBeLessThan(0.2);
  });

  it('turns a foot to its own heading when the seat asks for it', async () => {
    const { person } = await mover();
    const c = new Carriage(person, measure(person), 0.2);
    person.seat = c.seat;
    c.seat.turn = { L: 0.5, R: -0.3 };
    c.orient(0, 0.82, 0, 0, 0.1, 0);
    c.foot('L', 0.1, -0.72, 0, [0, 0.3, 1], 0);
    c.foot('R', 0.1, -0.72, 0, [0, 0.3, 1], 0);
    for (let i = 0; i < 40; i++) person.update(DT);
    for (const [side, want] of [['L', 0.5], ['R', -0.3]] as const) {
      const toe = bonePos(person, `Bip01_${side}_Toe0`).sub(bonePos(person, `Bip01_${side}_Foot`));
      expect(Math.abs(angleTo(Math.atan2(toe.x, toe.z), want))).toBeLessThan(0.05);
    }
  });

  it('bends the spine, not only the pelvis, and the carriage knows where that puts the shoulders and head', async () => {
    const { person } = await mover();
    const c = new Carriage(person, measure(person), 0.2);
    person.seat = c.seat;
    const set = (bend: number, side: number, twist: number): void => {
      c.orient(0.2, 0.7, -0.1, 0.5, 0.9, 0.1);
      c.trunk(bend, side, twist);
      c.foot('L', 0.1, -0.7, 0.1, [0, 0.3, 1], 0);
      c.foot('R', 0.1, -0.7, 0.1, [0, 0.3, 1], 0);
      for (let i = 0; i < 40; i++) person.update(DT);
    };
    c.seat.head = { pitch: 0 };
    set(0, 0, 0);
    const was = { head: bonePos(person, 'Bip01_Head').clone(), said: c.headAt(new Vector3()).clone(), L: bonePos(person, 'Bip01_L_UpperArm').clone(), saidL: c.shoulderAt(new Vector3(), 'L').clone() };
    // The carriage reckons from the body as it stands at rest; the idle pose it is laid over stands a few centimetres off that.
    expect(was.head.distanceTo(was.said)).toBeLessThan(0.05);
    expect(was.L.distanceTo(was.saidL)).toBeLessThan(0.05);
    for (const [bend, side, twist] of [[-0.5, 0, 0], [0.4, 0.2, 0], [-0.2, -0.15, 0.3]]) {
      set(bend, side, twist);
      const where = `${bend} ${side} ${twist}`;
      // The pelvis stays put; the head goes where the bend takes it, and the carriage said so.
      expect(bonePos(person, 'Bip01').distanceTo(c.seat.hip), where).toBeLessThan(0.01);
      const moved = bonePos(person, 'Bip01_Head').clone().sub(was.head);
      const said = c.headAt(new Vector3()).sub(was.said);
      expect(moved.length(), where).toBeGreaterThan(0.08);
      expect(moved.distanceTo(said), where).toBeLessThan(0.03);
      const movedL = bonePos(person, 'Bip01_L_UpperArm').clone().sub(was.L);
      const saidL = c.shoulderAt(new Vector3(), 'L').sub(was.saidL);
      expect(movedL.distanceTo(saidL), where).toBeLessThan(0.03);
      expect(bonePos(person, 'Bip01_L_UpperArm').distanceTo(c.shoulderAt(new Vector3(), 'L')), where).toBeLessThan(0.06);
    }
    // Shoulders: a shrug lifts the joint toward the ear, along the body.
    set(0, 0, 0);
    const low = bonePos(person, 'Bip01_L_UpperArm');
    c.collar('L', 0.6, 0);
    for (let i = 0; i < 5; i++) person.update(DT);
    const high = bonePos(person, 'Bip01_L_UpperArm');
    expect(high.clone().sub(low).dot(c.up)).toBeGreaterThan(0.03);
    expect(high.distanceTo(c.shoulderAt(new Vector3(), 'L'))).toBeLessThan(0.05);
    expect(allFinite(person)).toBe(true);
  });

  it('holds the head as the carriage says, turns a foot out about its shin and closes the fingers', async () => {
    const { person } = await mover();
    const c = new Carriage(person, measure(person), 0.2);
    person.seat = c.seat;
    const pose = (): void => {
      c.orient(0, 0.8, 0, 0, 0, 0);
      c.foot('L', 0.1, -0.7, 0.1, [0, 0.3, 1], 0);
      c.foot('R', 0.1, -0.7, 0.1, [0, 0.3, 1], 0);
      for (let i = 0; i < 40; i++) person.update(DT);
    };
    const faces = (): Vector3 => bonePos(person, 'Bip01_Head').clone().sub(bonePos(person, 'Bip01_Neck')).normalize();
    c.seat.head = { pitch: 0 };
    pose();
    const level = faces();
    c.seat.head.pitch = -0.6;
    pose();
    // Chin up: the head's joint swings back over the neck.
    expect(faces().z).toBeLessThan(level.z - 0.15);

    const toe = (side: 'L' | 'R'): number => { const t = bonePos(person, `Bip01_${side}_Toe0`).sub(bonePos(person, `Bip01_${side}_Foot`)); return Math.atan2(t.x, t.z); };
    const before = { L: toe('L'), R: toe('R') };
    c.seat.splay = { L: 0.6, R: 0.6 };
    pose();
    // Left toes to her left (+x), right toes to her right.
    expect(angleTo(before.L, toe('L'))).toBeGreaterThan(0.4);
    expect(angleTo(before.R, toe('R'))).toBeLessThan(-0.4);

    const spread = (): number => {
      const d = (f: number): Vector3 => bonePos(person, `Bip01_L_Finger${f}1`).sub(bonePos(person, `Bip01_L_Finger${f}`)).normalize();
      return d(1).angleTo(d(4));
    };
    const flat = [0.1, 0.05, 0.04, 0.05, 0.07] as const;
    const hand = (): void => { c.arm('L', 1, [0.1, -0.3, 0.3], [0, 0, 1], [0, -1, 0], [1, 0, 0], flat); for (let i = 0; i < 30; i++) person.update(DT); };
    hand();
    const open = spread();
    c.together = 1;
    hand();
    expect(spread()).toBeLessThan(open * 0.4);
  });

  it('lets go cleanly: no seat, back upright on the walking pose', async () => {
    const { person } = await mover();
    const stand = bonePos(person, 'Bip01_Head').y;
    const c = new Carriage(person, measure(person), 0.2);
    person.seat = c.seat;
    c.orient(0, 0.4, 0, 0, -1.2, 0.3);
    c.foot('L', 0.1, -0.2, 0.5, [0, 1, 0.2], 0.5);
    c.foot('R', 0.1, -0.2, 0.5, [0, 1, 0.2], 0.5);
    for (let i = 0; i < 40; i++) person.update(DT);
    person.place(0, 0, 0);
    person.seat = null;
    for (let i = 0; i < 90; i++) person.update(DT);
    expect(Math.abs(bonePos(person, 'Bip01_Head').y - stand)).toBeLessThan(0.03);
  });
});
