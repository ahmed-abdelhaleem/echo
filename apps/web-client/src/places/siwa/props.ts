import { ConeGeometry, CylinderGeometry, SphereGeometry, Vector3, type Object3D } from 'three';
import { Fire as Flames } from '../../open/fire';
import { setLamp } from '../town-sky-lamps';
import type { OpenBuild } from '../../open/build';
import { signAtlas } from '../../open/signs';
import { hashed, meltedBlock, vary, type Mason } from './mason';
import type { Palette } from './materials';
import { LAKE, ROAD_RECTS, SHALI, SPOTS, SPRING, STREET_LAMPS, ground } from './plan';

/**
 * What stands about: the three orange street lamps, power poles and their sagging wires, the
 * signs in Arabic, a town mosque with its minaret, gas cylinders, frond stacks, crates and
 * oil drums at the kerb, a parked cart, the camp in the dunes with its fire, embers and the
 * night's blanket and tea things, a café on Fatnas.
 */

const PALM_LOG = 0x6e5a43;
void PALM_LOG;

export interface Props {
  /** The camp's fire: flicker, embers. */
  fire: Fire;
  signs: Object3D[];
}

export function props(b: OpenBuild, p: Palette, m: Mason): Props {
  const r = hashed(5151);
  // ---- street lamps: concrete poles with a sodium head, orange at night.
  for (const l of STREET_LAMPS) {
    const y = ground(l.x, l.z);
    m.box(p.stone, 0xb8b2a6, l.x, y + 2.8, l.z, 0.18, 5.6, 0.18);
    const toRoad = l.z < 0 ? 1 : -1;
    m.box(p.metal, 0x6a6a66, l.x, y + 5.55, l.z + toRoad * 0.6, 0.08, 0.08, 1.2);
    m.box(p.metal, 0x3a3a38, l.x, y + 5.5, l.z + toRoad * 1.2, 0.4, 0.14, 0.5);
    m.box(p.glow, 0xffa040, l.x, y + 5.42, l.z + toRoad * 1.2, 0.3, 0.03, 0.4);
    b.lamps.push({ at: new Vector3(l.x, y + 5.3, l.z + toRoad * 1.2), color: 0xff9a3c, power: 10, reach: 18 });
    b.world.post('lamp', l.x, l.z, 0.12, 5.6);
  }
  // Warm light from the tea houses and a few doorways, by night.
  for (const [x, z] of [[27.5, -26], [12, 8.2], [-8, -45.6], [76, -4.9], [-24.6, -18]] as const) b.lamps.push({ at: new Vector3(x, 2.6, z), color: 0xffc27a, power: 3.5, reach: 7, glow: false });

  // ---- power poles along Market Road's north side and the lanes, wires sagging between.
  const poles: Vector3[] = [];
  for (let x = -54; x <= 156; x += 26) poles.push(new Vector3(x, 0, -4.9));
  for (let z = -20; z >= -130; z -= 28) poles.push(new Vector3(56.2, 0, z));
  for (const q of poles) {
    q.y = ground(q.x, q.z);
    m.put(p.wood, new CylinderGeometry(0.1, 0.14, 8, 7), vary(0x5a4a3a, r, 0.1), q.x, q.y + 4, q.z);
    m.box(p.wood, 0x5a4a3a, q.x, q.y + 7.6, q.z, 1.4, 0.1, 0.1, q.z < -10 ? Math.PI / 2 : 0);
    b.world.post('pole', q.x, q.z, 0.16, 8);
  }
  const wire = (a: Vector3, c: Vector3, off: number): void => {
    const n = 8;
    let prev = a.clone();
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const pt = new Vector3().lerpVectors(a, c, t);
      pt.y -= Math.sin(t * Math.PI) * 0.6;
      m.log(p.metal, 0x1a1a1a, prev, pt, 0.012, 3, { cast: false });
      prev = pt;
    }
    void off;
  };
  for (let i = 1; i < poles.length; i++) {
    const a = poles[i - 1];
    const c = poles[i];
    if (Math.hypot(a.x - c.x, a.z - c.z) > 40) continue;
    for (const s of [-0.6, 0.6]) {
      const across = a.z < -10 ? new Vector3(0, 0, s) : new Vector3(s, 0, 0);
      wire(new Vector3(a.x, a.y + 7.6, a.z).add(across), new Vector3(c.x, c.y + 7.6, c.z).add(across), s);
    }
  }
  // House drops: a wire from a pole to a few roofs across the road.
  for (const q of poles.slice(0, 8)) wire(new Vector3(q.x, q.y + 7.4, q.z), new Vector3(q.x + 4, 6.2, q.z + 10.5), 0);

  // ---- the town mosque: plaster, a slim minaret with a balcony and loudspeakers, south of Market Road.
  const mx = 66;
  const mz = 14;
  m.put(p.plaster, meltedBlock(9, 5, 8, 0.08, 3, 1.2), 0xefe9dd, mx - 3, 0, mz + 4);
  m.put(p.plaster, new CylinderGeometry(1.1, 1.3, 16, 12), 0xefe9dd, mx + 2.5, 8, mz + 1.5);
  m.put(p.plaster, new CylinderGeometry(1.7, 1.5, 0.5, 12), 0xe2d8c4, mx + 2.5, 12.4, mz + 1.5);
  m.put(p.plaster, new CylinderGeometry(0.9, 1.0, 3, 12), 0xefe9dd, mx + 2.5, 17.5, mz + 1.5);
  m.put(p.plaster, new ConeGeometry(1.0, 2.4, 12), 0x3f7a6a, mx + 2.5, 20.2, mz + 1.5);
  m.put(p.metal, new SphereGeometry(0.18, 8, 6), 0xd9b23a, mx + 2.5, 21.6, mz + 1.5);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    m.box(p.metal, 0x9a9a9a, mx + 2.5 + Math.sin(a) * 0.95, 18.4, mz + 1.5 + Math.cos(a) * 0.95, 0.3, 0.4, 0.3, a);
  }
  for (const s of [-1, 1]) m.box(p.dark, 0x2a2018, mx - 3 + s * 2.4, 2.2, mz - 0.02, 1, 2.2, 0.1);
  m.box(p.paint, 0x3f7a6a, mx - 3, 1.2, mz - 0.03, 1.4, 2.4, 0.08);
  b.world.box('mosque', mx - 3, mz + 4, 9, 8, { y1: 5, camera: true });
  b.world.post('minaret', mx + 2.5, mz + 1.5, 1.35, 16);

  // ---- kerbside clutter: gas cylinders, crates, an oil drum, frond stacks, a parked cart's shafts.
  const clutter: [number, number][] = [[-50, -5.4], [-30, 5.4], [-4, 5.4], [26, 5.4], [48, -5.4], [92, -5.4], [110, 5.4], [132, -5.4], [150, 5.4], [-44, 5.4]];
  for (const [x, z] of clutter) {
    const k = r();
    if (k < 0.3) for (let i = 0; i < 3; i++) m.put(p.metal, new CylinderGeometry(0.15, 0.15, 0.6, 10), [0x2a6ac8, 0x9a2a2a, 0x8a8a8a][i % 3], x + i * 0.34, 0.42, z);
    else if (k < 0.55) for (let i = 0; i < 4; i++) m.box(p.wood, vary(0x9a7a52, r, 0.1), x + (i % 2) * 0.6, 0.27 + Math.floor(i / 2) * 0.4, z, 0.55, 0.38, 0.4, r() * 0.2);
    else if (k < 0.75) m.put(p.metal, new CylinderGeometry(0.3, 0.3, 0.9, 12), [0x2a5a8a, 0x5a6a3a, 0x8a3a2a][Math.floor(r() * 3)], x, 0.57, z);
    else for (let i = 0; i < 9; i++) m.box(p.frond, vary(0xb49a6a, r, 0.1), x + (r() - 0.5) * 0.4, 0.15 + i * 0.07, z + (r() - 0.5) * 0.2, 2.6, 0.06, 0.4, (r() - 0.5) * 0.3);
    b.world.box('clutter', x + 0.3, z, 1.3, 0.8, { y1: 1 });
  }

  // ---- the square's middle: a round raised bed of palms with a whitewashed kerb to sit on,
  // and two handcarts of fruit and vegetables under umbrellas.
  {
    const cx = 1.8;
    const cz = -27.8;
    m.put(p.plaster, new CylinderGeometry(3.2, 3.3, 0.5, 28), 0xece6d8, cx, 0.25, cz);
    m.put(p.earth, new CylinderGeometry(2.95, 2.95, 0.06, 28), 0x6a5038, cx, 0.5, cz, 0, { cast: false });
    b.world.post('square-bed', cx, cz, 3.3, 0.5);
    const carts: [number, number, number, number][] = [[-14, -30, 0.3, 0xd9731e], [16, -36, -0.4, 0xc23a2a]];
    for (const [x, z, yaw, fruit] of carts) {
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      m.box(p.wood, 0x7a5a3a, x, 0.82, z, 1.2, 0.08, 2.0, yaw);
      for (const s of [-1, 1]) {
        m.box(p.wood, 0x6a4a2a, x + Math.cos(yaw) * s * 0.6, 0.95, z - Math.sin(yaw) * s * 0.6, 0.05, 0.22, 2.0, yaw);
        m.put(p.metal, new CylinderGeometry(0.38, 0.38, 0.06, 14).rotateZ(Math.PI / 2), 0x3a3a3a, x + Math.cos(yaw) * s * 0.66, 0.38, z - Math.sin(yaw) * s * 0.66, yaw);
      }
      m.log(p.wood, 0x6a4a2a, new Vector3(x - fx * 1, 0.8, z - fz * 1), new Vector3(x - fx * 2.1, 0.55, z - fz * 2.1), 0.03, 5);
      m.box(p.wood, 0x6a4a2a, x + fx * 0.9, 0.4, z + fz * 0.9, 0.05, 0.8, 0.05, yaw);
      // Fruit heaped in rows.
      for (let i = 0; i < 18; i++) {
        const a = (i % 3) - 1;
        const c = Math.floor(i / 3) - 2.5;
        m.put(p.goods, new SphereGeometry(0.11, 7, 5), vary(i < 9 ? fruit : 0x3f7a2a, r, 0.12), x + Math.cos(yaw) * a * 0.3 + fx * c * 0.3, 0.94 + (a === 0 ? 0.08 : 0), z - Math.sin(yaw) * a * 0.3 + fz * c * 0.3);
      }
      // A faded umbrella.
      m.log(p.metal, 0x8a8a8a, new Vector3(x + fx * 0.8, 0.85, z + fz * 0.8), new Vector3(x + fx * 0.8, 2.4, z + fz * 0.8), 0.02, 5);
      m.put(p.cloth, new ConeGeometry(1.3, 0.4, 8, 1, true), 0x3a6ab0, x + fx * 0.6, 2.45, z + fz * 0.6);
      b.world.box('fruit-cart', x, z, 1.3, 2.2, { yaw, y1: 1.1 });
    }
  }

  // ---- signs, drawn in the browser's own Arabic.
  const atlas = signAtlas('siwa', b.own);
  const signs: Object3D[] = [];
  const sign = (id: string, x: number, z: number, yaw: number, posts?: number, y?: number): void => {
    const g = atlas.board(id, posts ? { posts } : {});
    g.position.set(x, y ?? ground(x, z), z);
    // Boards face -z in their own space.
    g.rotation.y = yaw + Math.PI;
    b.scene.add(g);
    signs.push(g);
    if (posts) b.world.post(`sign-${id}`, x, z, 0.1, posts);
  };
  sign('siwa', -66.5, -120, Math.PI, 1.6);
  sign('matruh', SPOTS.matruhSign.x, SPOTS.matruhSign.z, 0, 1.8);
  // Over the gate at the foot of Shali's path.
  const fy = Math.atan2(SHALI.terrace.x - SHALI.pathFoot.x, SHALI.terrace.z - SHALI.pathFoot.z);
  sign('shali', SHALI.pathFoot.x + Math.sin(fy) * 0.5 + Math.cos(fy) * 3.6, SHALI.pathFoot.z + Math.cos(fy) * 0.5 - Math.sin(fy) * 3.6, fy + Math.PI, 1.2);
  sign('market', -22.5, -6.4, 0, 2.1);
  // The date shop's board over its opening, the olive shop's over its.
  sign('dates', SPOTS.dateCounter.x + 0.35, -12, -Math.PI / 2, undefined, 3.6);
  sign('olive-oil', SPOTS.oliveShop.x + 0.35, SPOTS.oliveShop.z, Math.PI / 2, undefined, 3.4);
  sign('dates', 36, -4.85, 0, undefined, 3.4);
  sign('cleopatra', 104, 94, -Math.PI / 2, 1.6);
  sign('salt-lake', -66, 26.4, -Math.PI / 2, 1.6);
  sign('no-swimming', SPOTS.thirdPoolBoard.x, SPOTS.thirdPoolBoard.z, -Math.PI / 2, 1.4);

  // ---- the camp in the dunes: the fire's ring of stones, blankets, a tea tray, a palm-log bench.
  const fire = camp(b, p, m);
  void LAKE; void SPRING; void ROAD_RECTS;
  return { fire, signs };
}

/** The fire at the camp (72, 146): stones, burning palm wood, the shared flames and sparks, a bed of embers, its light. */
export interface Fire { object: Object3D; update(dt: number, now: number, lit: boolean): void; at: Vector3 }

/** The fire's two lights: one over the flames that reaches the rugs and the car, one low on the sand that makes the hot ring round the stones. */
const FIRE_LAMP = { up: 0.75, color: 0xff6a18, power: 9, reach: 7.5 } as const;
const FIRE_RING = { dx: 0.7, up: 0.3, color: 0xff5a10, power: 3.4, reach: 3.2 } as const;

function camp(b: OpenBuild, p: Palette, m: Mason): Fire {
  const c = SPOTS.campFire;
  const y = ground(c.x, c.z);
  const r = hashed(146);
  for (let i = 0; i < 15; i++) {
    const a = (i / 15) * Math.PI * 2 + r() * 0.2;
    const rad = 0.09 + r() * 0.05;
    // Blackened on the side toward the fire, so the ring reads as stones that have burnt for years.
    m.put(p.stone, new SphereGeometry(rad, 6, 4), vary(i % 3 ? 0x4a4038 : 0x2e2925, r, 0.12), c.x + Math.cos(a) * (0.56 + r() * 0.06), y + rad * 0.45, c.z + Math.sin(a) * (0.56 + r() * 0.06), r() * 3, { scale: new Vector3(1.3, 0.75, 1) });
  }
  // Charred palm wood laid in a cone, burnt through at the heart.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + r() * 0.3;
    m.log(p.palmWood, 0x1e1712, new Vector3(c.x + Math.cos(a) * 0.45, y + 0.04, c.z + Math.sin(a) * 0.45), new Vector3(c.x + Math.cos(a) * 0.1, y + 0.3 + r() * 0.1, c.z + Math.sin(a) * 0.1), 0.05, 5);
  }
  // The bed of embers under the wood: a dull red glow and lumps of coal glowing orange through ash.
  m.put(p.glow, new SphereGeometry(0.3, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0x260700, c.x, y + 0.005, c.z, 0, { cast: false, scale: new Vector3(1, 0.18, 1) });
  for (let i = 0; i < 16; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * 0.34;
    const hot = r();
    m.put(hot > 0.45 ? p.glow : p.stone, new SphereGeometry(0.03 + r() * 0.03, 5, 3), hot > 0.45 ? vary(hot > 0.8 ? 0xc84a10 : 0x7a1e06, r, 0.1) : vary(0x3a3230, r, 0.2), c.x + Math.cos(a) * d, y + 0.03, c.z + Math.sin(a) * d, r() * 3, { cast: false, scale: new Vector3(1.3, 0.6, 1) });
  }
  b.world.post('fire', c.x, c.z, 0.75, 0.4);
  // Rugs and blankets on the sand on the south and west sides; the bench log on the north.
  m.box(p.cloth, 0x8a2a2a, c.x - 2.6, y + 0.02, c.z + 1.2, 2.2, 0.03, 1.4, 0.4, { cast: false });
  m.box(p.cloth, 0x2a4a6a, c.x + 2.4, y + 0.02, c.z + 2.0, 2.4, 0.03, 1.4, -0.3, { cast: false });
  m.log(p.palmWood, PALM_LOG, new Vector3(c.x - 1.4, y + 0.22, c.z - 2.0), new Vector3(c.x + 1.4, y + 0.22, c.z - 2.0), 0.2, 8);
  b.world.box('camp-log', c.x, c.z - 2.0, 2.8, 0.45, { y1: 0.42 });
  // The tea tray, pot and glasses are the stories' own (they are poured from and handed round).
  // A pile of palm wood for later.
  for (let i = 0; i < 6; i++) m.log(p.palmWood, vary(PALM_LOG, r, 0.15), new Vector3(c.x - 3.2, y + 0.1 + i * 0.08, c.z - 0.6 + i * 0.1), new Vector3(c.x - 3.2 + 1.6, y + 0.12 + i * 0.07, c.z - 0.2 + i * 0.05), 0.06, 5);
  b.world.box('wood-pile', c.x - 2.4, c.z - 0.3, 1.8, 0.9, { y1: 0.5 });
  // Its light: one orange lamp low over the flames, and a small one on the sand for the hot ring;
  // both breathe with the flames (setLamp below), so the light on the rugs and faces flickers.
  const lampAt = new Vector3(c.x, y + FIRE_LAMP.up, c.z);
  const ringAt = new Vector3(c.x + FIRE_RING.dx, y + FIRE_RING.up, c.z);
  b.lamps.push({ at: lampAt, color: FIRE_LAMP.color, power: FIRE_LAMP.power, reach: FIRE_LAMP.reach });
  b.lamps.push({ at: ringAt, color: FIRE_RING.color, power: FIRE_RING.power, reach: FIRE_RING.reach, glow: false });

  // The flames and sparks: the shared fire (src/open/fire.ts), the sparks carried south with the night wind.
  // A camp fire is more than one flame: the main one in the heart, two lower ones licking up off the
  // ends of the logs, so it is full and deep orange where they overlap (the sheets are see-through).
  const wind = { x: 0.08, z: 0.32 };
  const fire = new Flames(b.own, { height: 1.0, width: 0.8, sparks: 30, wind, seed: 3 });
  fire.object.position.set(c.x, y + 0.06, c.z);
  const licks = [[-0.17, 0.08, 0.62, 0.42, 7], [0.16, -0.1, 0.55, 0.38, 11]].map(([dx, dz, h, w, seed]) => {
    const f = new Flames(b.own, { height: h, width: w, sparks: 0, wind, seed });
    f.object.position.set(c.x + dx, y + 0.05, c.z + dz);
    return f;
  });
  b.scene.add(fire.object, ...licks.map((f) => f.object));
  let shown = -1;
  return {
    object: fire.object, at: new Vector3(c.x, y + 0.5, c.z),
    update: (_dt, now, lit) => {
      const glow = fire.update(now, lit);
      for (const f of licks) f.update(now, lit);
      // The lamp grid only exists after the sky has loaded it; setLamp does nothing before.
      if (!lit && shown === 0) return;
      shown = lit ? 1 : 0;
      setLamp(lampAt, glow);
      setLamp(ringAt, glow * (0.85 + 0.15 * Math.sin(now * 17.3)));
    },
  };
}

/**
 * Footprints trodden into the sand round the camp by the evening's coming and going: car to fire,
 * fire to the tent, round the rugs, out to the wood pile and to where one lies back to look up.
 * Left and right feet along each way, a stride apart, a little wandering; the same every time.
 */
export function campPrints(): readonly { x: number; z: number; yaw: number }[] {
  const c = SPOTS.campFire;
  const r = hashed(1461);
  const ways: [number, number][][] = [
    [[73.5, 141.9], [74.4, 143.6], [74.3, 145.2], [73.4, 146.6], [72.6, 147.3]],
    [[70.2, 141.8], [69.6, 143.6], [68.6, 145.2], [67.4, 147.2], [66.4, 148.6]],
    [[c.x - 1.2, c.z + 0.9], [c.x - 1.0, c.z + 2.4], [c.x + 0.8, c.z + 2.8], [c.x + 1.4, c.z + 1.2]],
    [[c.x - 1.0, c.z - 1.2], [c.x - 2.0, c.z - 1.1], [c.x - 2.9, c.z - 0.6]],
    [[c.x + 2.6, c.z - 0.4], [c.x + 4.2, c.z + 1.0], [c.x + 5.6, c.z + 3.2], [c.x + 6.4, c.z + 4.4]],
    [[c.x - 3.6, c.z + 3.0], [c.x - 5.2, c.z + 5.6], [c.x - 6.2, c.z + 8.4]],
  ];
  const out: { x: number; z: number; yaw: number }[] = [];
  for (const way of ways) {
    let left = r() < 0.5;
    for (let i = 0; i + 1 < way.length; i++) {
      const [ax, az] = way[i];
      const [bx, bz] = way[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      const yaw = Math.atan2(bx - ax, bz - az);
      for (let d = 0; d < len; d += 0.34 + r() * 0.06) {
        const side = left ? -0.1 : 0.1;
        left = !left;
        const t = d / len;
        out.push({ x: ax + (bx - ax) * t + Math.cos(yaw) * side + (r() - 0.5) * 0.04, z: az + (bz - az) * t - Math.sin(yaw) * side + (r() - 0.5) * 0.04, yaw: yaw + (r() - 0.5) * 0.25 });
      }
    }
  }
  return out;
}
