import { BoxGeometry, Color, Float32BufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, Object3D, SphereGeometry, Vector3, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FINGERS } from '../character/hands';
import { groundAt } from '../places/town-plan';
import type { Loan, Moment, MomentStage } from '../play/moment';
import type { StoryContext } from './common';
import { ease } from './do-body';
import { beat } from './do-hour';
import { pocket } from './do-fruit';

/** Pigeons on the square in the afternoon; gulls on the promenade by the pier later on. */
export const FEED = {
  pigeons: { x: 9.5, z: 22.5, colours: [0x8a909c, 0x565c6a, 0xc4524a], size: 1 },
  gulls: { x: -9, z: 58.6, colours: [0xeceae4, 0xa9aeb4, 0xe0b23a], size: 1.45 },
} as const;
const N = 6, CRUMBS = 14;

/** A small bird standing, built along +Z: body, head, beak or feet in the third colour. */
function bird(colours: readonly number[]): BufferGeometry {
  const parts = [
    new SphereGeometry(0.07, 8, 6).scale(0.9, 0.75, 1.6).translate(0, 0.13, 0),
    new SphereGeometry(0.042, 8, 6).translate(0, 0.21, 0.09),
    new BoxGeometry(0.014, 0.012, 0.04).translate(0, 0.205, 0.14),
    new BoxGeometry(0.06, 0.07, 0.012).translate(0, 0.04, 0),
  ];
  const c = new Color();
  for (const [i, g] of parts.entries()) {
    g.deleteAttribute('uv');
    c.set(colours[i === 0 ? 0 : i === 1 ? 1 : 2]);
    g.setAttribute('color', new Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => [c.r, c.g, c.b]).flat(), 3));
  }
  return mergeGeometries(parts)!;
}

interface Bird { x: number; y: number; z: number; yaw: number; mode: 0 | 1 | 2 | 3; t: number; tx: number; tz: number; peck: number }
const AWAY = 0, COMING = 1, GROUND = 2, LEAVING = 3;
const o = new Object3D(), m1 = new Matrix4(), v1 = new Vector3();

/** Crumbs from the pocket (or the roll, or the apple core) for the birds. Nothing is counted. */
export function feed(c: StoryContext): Moment {
  const kinds = (['pigeons', 'gulls'] as const).map((k) => {
    const mesh = new InstancedMesh(bird(FEED[k].colours), new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), N);
    mesh.frustumCulled = false;
    mesh.name = `do-${k}`;
    c.place.scene.add(mesh);
    return mesh;
  });
  const crumbs = new InstancedMesh(new BoxGeometry(0.022, 0.012, 0.018), new MeshStandardMaterial({ color: 0xe8d6aa, roughness: 0.9 }), CRUMBS);
  crumbs.frustumCulled = false;
  c.place.scene.add(crumbs);
  const lying: { x: number; z: number; on: boolean }[] = Array.from({ length: CRUMBS }, () => ({ x: 0, z: 0, on: false }));
  const flock: Bird[] = Array.from({ length: N }, () => ({ x: 0, y: 0, z: 0, yaw: 0, mode: AWAY, t: 0, tx: 0, tz: 0, peck: 0 }));
  const spot = (): (typeof FEED)[keyof typeof FEED] => (beat() === 'afternoon' ? FEED.pigeons : FEED.gulls);
  const at = new Vector3();
  const here = (): Vector3 => { const f = spot(); return at.set(f.x, groundAt(f.x, f.z), f.z); };
  const player = (): Vector3 => c.place.actors[0].person.position;
  let seed = 3; const rnd = (): number => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  let fed = 0; // crumbs eaten since the last toss

  const settle = (b: Bird, x: number, z: number): void => { b.mode = GROUND; b.x = x; b.z = z; b.t = rnd() * 2; b.tx = x; b.tz = z; };
  /** Two birds about at first, so there is something to notice. */
  const reset = (): void => {
    const f = spot();
    for (const [i, b] of flock.entries()) { b.mode = AWAY; if (i < 2) settle(b, f.x + (i ? 1.4 : -1.1), f.z + (i ? 0.6 : -0.8)); }
    for (const l of lying) l.on = false;
    fed = 0;
  };

  /** Hand into the pocket, out, and a low sweep forward that lets the crumbs go. */
  async function toss(s: MomentStage, _loan: Loan): Promise<void> {
    const p = s.player.person;
    const arm = p.arms.R;
    const with_ = s.player.hands.item?.id === 'roll' ? 'roll' : pocket.core ? 'core' : 'crumbs';
    if (with_ === 'core') pocket.core = false;
    const F = p.forward(new Vector3());
    const R = new Vector3(-F.z, 0, F.x);
    const z = new Vector3(0, -1, 0);
    const from = new Vector3().copy(p.position).addScaledVector(R, 0.2).addScaledVector(F, 0.12).setY(p.position.y + 0.95);
    const to = new Vector3().copy(p.position).addScaledVector(R, 0.12).addScaledVector(F, 0.5).setY(p.position.y + 1.05);
    const x = new Vector3().crossVectors(F, z);
    const busy = !!s.player.hands.item;
    try {
      if (!busy) {
        await s.time.run(0.45, (k) => { arm.weight = ease(k, 0, 1); arm.palm.makeBasis(x, F, z).setPosition(from); arm.fingers = FINGERS.relaxed; });
        s.sound('cloth', p.position);
        await s.time.run(0.3, (k) => { arm.palm.makeBasis(x, F, z).setPosition(v1.lerpVectors(from, to, ease(k, 0, 1))); arm.fingers = k > 0.6 ? FINGERS.open : FINGERS.relaxed; arm.fingerWeight = 1; });
      } else await s.time.wait(0.4);
      // Where they land: a loose scatter a metre or two ahead.
      const n = with_ === 'core' ? 1 : with_ === 'roll' ? 8 : CRUMBS;
      for (let i = 0; i < CRUMBS; i++) {
        const l = lying[i];
        l.on = i < n;
        const a = (rnd() - 0.5) * 1.2;
        const d = 1.1 + rnd() * 1.1;
        l.x = p.position.x + Math.sin(p.yaw + a) * d;
        l.z = p.position.z + Math.cos(p.yaw + a) * d;
      }
      fed = 0;
      // The rest of the flock comes in from the sky over a few seconds.
      for (const [i, b] of flock.entries()) {
        if (b.mode === GROUND) { b.t = 0; continue; }
        const a = rnd() * Math.PI * 2;
        b.mode = COMING; b.t = 0.8 + i * 0.7 + rnd();
        b.x = lying[0].x + Math.sin(a) * 18; b.z = lying[0].z + Math.cos(a) * 18; b.y = groundAt(b.x, b.z) + 9;
      }
      if (beat() !== 'afternoon') s.sound('gull', here());
      if (!busy) await s.time.run(0.4, (k) => { arm.weight = 1 - ease(k, 0, 1); });
    } finally {
      if (!busy) { arm.weight = 0; arm.fingerWeight = 0; arm.fingers = FINGERS.relaxed; }
    }
  }

  const write = (): void => {
    const pigeons = beat() === 'afternoon';
    const mesh = kinds[pigeons ? 0 : 1];
    kinds[pigeons ? 1 : 0].visible = false;
    mesh.visible = true;
    const size = (pigeons ? FEED.pigeons : FEED.gulls).size;
    for (let i = 0; i < N; i++) {
      const b = flock[i];
      o.position.set(b.x, b.y, b.z);
      o.rotation.set(b.peck > 0 ? 0.6 * Math.max(0, Math.sin(b.peck * 14)) : b.mode === GROUND ? 0 : -0.2, b.yaw, 0, 'YXZ');
      o.scale.setScalar(b.mode === AWAY ? 0 : size);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < CRUMBS; i++) {
      const l = lying[i];
      m1.makeRotationY(i * 1.7).setPosition(l.x, groundAt(l.x, l.z) + 0.004, l.z);
      if (!l.on) m1.makeScale(0, 0, 0);
      crumbs.setMatrixAt(i, m1);
    }
    crumbs.instanceMatrix.needsUpdate = true;
  };

  /** One bird's step: fly in, hop about pecking crumbs, fly off when somebody comes too close. */
  const step = (b: Bird, dt: number, p: Vector3): void => {
    if (b.mode === AWAY) return;
    if (b.mode === GROUND && Math.hypot(p.x - b.x, p.z - b.z) < 0.9) { b.mode = LEAVING; b.yaw = Math.atan2(b.x - p.x, b.z - p.z); b.t = 4; }
    if (b.mode === COMING) {
      b.t -= dt;
      if (b.t > 0) return;
      let l = lying[0];
      for (let i = 0; i < CRUMBS; i++) if (lying[i].on) { l = lying[i]; break; }
      const dx = l.x + 0.3 - b.x;
      const dz = l.z - 0.2 - b.z;
      const d = Math.hypot(dx, dz);
      b.yaw = Math.atan2(dx, dz);
      const k = Math.min(1, (5 * dt) / Math.max(d, 0.01));
      b.x += dx * k; b.z += dz * k;
      const floor = groundAt(b.x, b.z);
      b.y = floor + (b.y - floor) * Math.max(0, 1 - dt * (d < 4 ? 2.5 : 0.4));
      if (d < 0.2 && b.y - floor < 0.06) settle(b, b.x, b.z);
      return;
    }
    if (b.mode === LEAVING) {
      b.t -= dt;
      b.x += Math.sin(b.yaw) * 5 * dt; b.z += Math.cos(b.yaw) * 5 * dt; b.y += 2.2 * dt;
      if (b.t <= 0) b.mode = AWAY;
      return;
    }
    // On the ground: toward the nearest crumb, peck it up; otherwise a hop now and then.
    b.peck = Math.max(0, b.peck - dt);
    b.t -= dt;
    let best = -1, bd = 6;
    for (let i = 0; i < CRUMBS; i++) { const l = lying[i]; if (!l.on) continue; const d = Math.hypot(l.x - b.x, l.z - b.z); if (d < bd) { bd = d; best = i; } }
    if (best >= 0 && b.peck <= 0) { b.tx = lying[best].x; b.tz = lying[best].z; if (bd < 0.08) { lying[best].on = false; b.peck = 0.6; fed++; } }
    else if (b.t <= 0) { b.t = 1 + rnd() * 2.5; b.tx = b.x + (rnd() - 0.5) * 0.9; b.tz = b.z + (rnd() - 0.5) * 0.9; if (rnd() < 0.5) b.peck = 0.6; }
    const dx = b.tx - b.x, dz = b.tz - b.z, d = Math.hypot(dx, dz);
    if (d > 0.03 && b.peck <= 0) { b.yaw = Math.atan2(dx, dz); const k = Math.min(1, (0.7 * dt) / d); b.x += dx * k; b.z += dz * k; }
    b.y = groundAt(b.x, b.z) + Math.abs(Math.sin(b.x * 9 + b.z * 7)) * 0.01;
  };

  reset();
  return {
    id: 'do-birds', title: 'Birds', notice: 'Birds poking about for crumbs.', beats: ['afternoon', 'evening', 'late'],
    at: here, radius: 7, leave: 16, repeat: true, actors: [], endings: {},
    update: (dt) => {
      const p = player();
      for (let i = 0; i < N; i++) step(flock[i], dt, p);
      write();
    },
    run: async (s) => {
      for (;;) {
        let go = false;
        const label = s.player.hands.item?.id === 'roll' ? 'Share the roll with the birds' : pocket.core ? 'Toss them the apple core' : 'Scatter some crumbs';
        const off = s.prompt({ id: 'crumbs', prompt: label, at: () => v1.copy(here()).setY(here().y + 0.4), reach: 3.2, run: () => { go = true; } });
        await s.time.until(() => go || s.distance(here()) > 9, 1e9);
        off();
        if (!go) return null;
        const first = fed === 0;
        await s.borrow((loan) => toss(s, loan));
        if (first && s.quiet) await s.time.until(() => fed >= 3, 20).then(() => (fed >= 3 ? s.think(beat() === 'afternoon' ? 'The brave one gets the most.' : 'Loud, for such a small supper.') : undefined)).catch(() => {});
      }
    },
    reset,
  };
}
