import {
  AdditiveBlending, CanvasTexture, CylinderGeometry, DoubleSide, ExtrudeGeometry, Group, IcosahedronGeometry, Path, Shape, LatheGeometry, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry,
  RepeatWrapping, SphereGeometry, TorusGeometry, Vector2, Vector3, type Object3D,
} from 'three';
import { grip, type ItemSpec } from '../play/item';
import { freeze } from '../world/build';
import { at, plain, slab } from '../world/kit';
import { painted, rod, seeded } from '../world/models';

/**
 * How fast a washing drum turns at a moment of its wash, in turns per second: it tumbles one
 * way, rests, tumbles back, and now and then goes into a short spin. Pure, so it can be tested.
 */
export function washCycle(t: number, offset = 0): number {
  const k = (t + offset) % 60;
  if (k > 48 && k < 56) {
    // The spin: winds up, holds, runs down.
    const s = k - 48;
    return Math.min(1, s / 2, (8 - s) / 2) * 6;
  }
  const phase = k % 14;
  if (phase > 11) return 0;
  // Ease in and out of each tumble, and come to rest before a spin.
  const ramp = Math.max(0, Math.min(1, phase / 0.8, (11 - phase) / 0.8, k < 48 ? (47.5 - k) / 0.8 : (60 - k) / 0.8));
  return (Math.floor(k / 14) % 2 ? -0.75 : 0.75) * ramp;
}

/** A dryer only goes one way, steadily, with a pause to cool now and then. */
export function dryCycle(t: number, offset = 0): number {
  const k = (t + offset) % 40;
  return k > 36 ? 0 : 0.85 * Math.min(1, k / 1.5, (36 - k) / 1.5);
}

/** Holes punched in stainless steel, for the inside of a drum. */
function perforated(): CanvasTexture {
  const t = painted(256, 256, (c) => {
    c.fillStyle = '#c9ced1';
    c.fillRect(0, 0, 256, 256);
    for (let y = 8; y < 256; y += 16) for (let x = (y / 16) % 2 ? 16 : 8; x < 256; x += 16) {
      c.fillStyle = '#2a2d30';
      c.beginPath();
      c.arc(x, y, 3.2, 0, 7);
      c.fill();
    }
  });
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(4, 2);
  return t;
}

export interface Machine {
  group: Group;
  /** Turns behind the glass. */
  drum: Group;
  door: Group;
  /** Point at the middle of the glass, world space, set after placing. */
  glass: Vector3;
  /** Point at the coin slot, local space. */
  slot: Vector3;
  /** Parts that move, to keep out of any merge. */
  moving: Object3D[];
  running: boolean;
  speed: number;
  angle: number;
  update: (dt: number, now: number) => void;
  setRunning: (on: boolean) => void;
}

export interface Shared {
  enamel: MeshStandardMaterial;
  chrome: MeshStandardMaterial;
  dark: MeshStandardMaterial;
  glass: MeshPhysicalMaterial;
  steel: MeshStandardMaterial;
  water: MeshPhysicalMaterial;
  led: MeshStandardMaterial;
  ledOff: MeshStandardMaterial;
  warm: MeshStandardMaterial;
}

export function shared(): Shared {
  const drum = perforated();
  return {
    enamel: plain(0xeceae4, 0.32, 0.05, { envMapIntensity: 0.9 }),
    chrome: plain(0xd6dade, 0.18, 1, { envMapIntensity: 1.2 }),
    dark: plain(0x2b2e31, 0.45, 0.2, { side: DoubleSide }),
    glass: new MeshPhysicalMaterial({ color: 0xd8e6ee, roughness: 0.03, transparent: true, opacity: 0.18, depthWrite: false, envMapIntensity: 1.6, clearcoat: 1 }),
    steel: new MeshStandardMaterial({ map: drum, color: 0xbfc5c9, roughness: 0.35, metalness: 0.85, side: DoubleSide, envMapIntensity: 0.8 }),
    water: new MeshPhysicalMaterial({ color: 0x9fc3d0, roughness: 0.15, transparent: true, opacity: 0.45, depthWrite: false, envMapIntensity: 1.2 }),
    led: new MeshStandardMaterial({ color: 0x0a2a10, emissive: 0x39ff6a, emissiveIntensity: 2.5 }),
    ledOff: new MeshStandardMaterial({ color: 0x2a1010, emissive: 0xff3a2a, emissiveIntensity: 1.6 }),
    warm: new MeshStandardMaterial({ color: 0x1a1208, emissive: 0xffc070, emissiveIntensity: 0.6, side: DoubleSide }),
  };
}

const CLOTHES = [0x2f4f7a, 0xb23a3a, 0xe8e2d4, 0x3f6a4a, 0xd9a03a, 0x6a4a7a, 0x262626, 0x9ab8d0];
const cloth = new Map<string, MeshStandardMaterial>();
/** Shared per colour, so a drum of washing merges down to a few draws. */
function fabric(c: number, dry: boolean): MeshStandardMaterial {
  const k = `${c}${dry}`;
  if (!cloth.has(k)) cloth.set(k, plain(c, dry ? 0.95 : 0.6, 0, { envMapIntensity: 0.3 }));
  return cloth.get(k)!;
}

/** Wet washing in a heap: a few squashed lumps, coloured. */
function load(r: () => number, radius: number, n: number, dry: boolean): Group {
  const g = new Group();
  for (let i = 0; i < n; i++) {
    // A crumpled lump: an icosphere pushed in and out at random.
    const geo = new IcosahedronGeometry(1, 2);
    const p = geo.attributes.position;
    for (let k = 0; k < p.count; k++) { const f = 0.75 + r() * 0.4; p.setXYZ(k, p.getX(k) * f, p.getY(k) * f, p.getZ(k) * f); }
    geo.computeVertexNormals();
    const m = new Mesh(geo, fabric(CLOTHES[Math.floor(r() * CLOTHES.length)], dry));
    const a = Math.PI * 1.15 + r() * Math.PI * 0.7;
    const d = radius * (0.55 + r() * 0.35);
    m.position.set(Math.cos(a) * d, Math.sin(a) * d, (r() - 0.5) * 0.3);
    m.scale.set(0.05 + r() * 0.05, 0.022 + r() * 0.02, 0.05 + r() * 0.05);
    m.rotation.set(r() * 3, r() * 3, r() * 3);
    g.add(m);
  }
  return g;
}

/**
 * A front-loading machine facing +Z of its own space, standing on y = 0. The drum turns about
 * Z behind a porthole; washers carry water and suds, dryers a warm light.
 */
export function machine(kind: 'washer' | 'dryer', m: Shared, seed: number, loaded: boolean): Machine {
  const r = seeded(seed);
  const [w, h, d] = kind === 'washer' ? [0.64, 0.86, 0.66] : [0.66, 0.74, 0.66];
  const group = new Group();
  const cy = kind === 'washer' ? 0.4 : 0.36;
  const R = kind === 'washer' ? 0.2 : 0.21;
  // A cabinet open at the porthole, so the drum shows: a pierced front, then sides, top and back.
  const face = new Shape().moveTo(-w / 2, 0).lineTo(w / 2, 0).lineTo(w / 2, h).lineTo(-w / 2, h).closePath();
  face.holes.push(new Path().absarc(0, cy, R + 0.01, 0, Math.PI * 2, true));
  const front = new Mesh(new ExtrudeGeometry(face, { depth: 0.025, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2, curveSegments: 40 }), m.enamel);
  front.position.z = -0.03;
  front.castShadow = front.receiveShadow = true;
  group.add(front);
  group.add(at(slab(0.02, h, d - 0.03, m.enamel, 0.004), -w / 2 + 0.01, h / 2, -d / 2 - 0.015), at(slab(0.02, h, d - 0.03, m.enamel, 0.004), w / 2 - 0.01, h / 2, -d / 2 - 0.015));
  group.add(at(slab(w, 0.02, d - 0.03, m.enamel, 0.006), 0, h - 0.01, -d / 2 - 0.015), at(slab(w, 0.02, d, m.dark, 0.004), 0, 0.01, -d / 2));
  group.add(at(slab(w, h, 0.02, m.dark, 0.004), 0, h / 2, -d + 0.01));
  // Control strip with a dial, a coin slot and a light.
  const panelH = kind === 'washer' ? 0.14 : 0.1;
  group.add(at(slab(w - 0.04, panelH, 0.02, kind === 'washer' ? m.dark : m.enamel, 0.008), 0, h - panelH / 2 - 0.02, 0.006));
  const dial = new Mesh(new CylinderGeometry(0.028, 0.03, 0.025, 24), m.chrome);
  dial.rotation.x = Math.PI / 2;
  group.add(at(dial, w * 0.28, h - panelH / 2 - 0.02, 0.025));
  const slot = new Vector3(-w * 0.22, h - panelH / 2 - 0.02, 0.02);
  group.add(at(slab(0.07, 0.045, 0.012, m.chrome, 0.004), slot.x, slot.y, 0.018));
  group.add(at(slab(0.03, 0.004, 0.004, m.dark, 0.001), slot.x, slot.y, 0.026));
  const lamp = new Mesh(new SphereGeometry(0.008, 10, 8), m.ledOff);
  group.add(at(lamp, w * 0.05, h - panelH / 2 - 0.02, 0.02));
  // Porthole.
  const door = new Group();
  door.position.set(0, cy, 0.006);
  const rim = new Mesh(new TorusGeometry(R + 0.02, 0.028, 14, 48), m.chrome);
  rim.scale.z = 0.7;
  const inner = new Mesh(new TorusGeometry(R - 0.005, 0.012, 10, 48), m.dark);
  inner.position.z = 0.01;
  // Domed glass, as real portholes bulge inward.
  const dome = new Mesh(new SphereGeometry(R * 1.6, 32, 12, 0, Math.PI * 2, 0, Math.asin(R / (R * 1.6))), m.glass);
  dome.rotation.x = -Math.PI / 2;
  dome.position.z = 0.02 - R * 1.6 * Math.cos(Math.asin(1 / 1.6));
  dome.scale.z = -1;
  dome.userData.treatAsOpaque = true;
  const hinge = slab(0.03, 0.12, 0.03, m.chrome, 0.008);
  hinge.position.set(-R - 0.03, 0, 0.0);
  door.add(rim, inner, dome, hinge);
  group.add(door);
  // A dark gasket round the opening, then the drum inside it.
  const gasket = new Mesh(new CylinderGeometry(R + 0.01, R + 0.04, 0.08, 40, 1, true), m.dark);
  gasket.rotation.x = Math.PI / 2;
  gasket.position.set(0, cy, -0.06);
  group.add(gasket);
  const drum = new Group();
  drum.position.set(0, cy, -0.3);
  const shell = new Mesh(new CylinderGeometry(R + 0.04, R + 0.04, 0.48, 40, 1, true), m.steel);
  shell.rotation.x = Math.PI / 2;
  const back = new Mesh(new CylinderGeometry(R + 0.04, R + 0.04, 0.01, 40), m.steel);
  back.rotation.x = Math.PI / 2;
  back.position.z = -0.24;
  drum.add(shell, back);
  // Three lifters, the ribs that carry the washing up and drop it.
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const lift = slab(0.035, 0.045, 0.44, m.steel, 0.01);
    lift.position.set(Math.cos(a) * (R + 0.02), Math.sin(a) * (R + 0.02), 0);
    lift.rotation.z = a + Math.PI / 2;
    drum.add(lift);
  }
  freeze(drum);
  const clothes = loaded ? load(r, R + 0.02, kind === 'washer' ? 14 : 16, kind === 'dryer') : new Group();
  freeze(clothes);
  // The washing tumbles with the drum but keeps falling back toward the bottom.
  const tumble = new Group();
  tumble.position.copy(drum.position);
  tumble.add(clothes);
  group.add(drum, tumble);
  let water: Mesh | null = null;
  if (kind === 'washer') {
    water = new Mesh(new PlaneGeometry((R + 0.03) * 1.7, 0.44), m.water);
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, cy - R * 0.55, -0.3);
    water.userData.treatAsOpaque = true;
    group.add(water);
  } else {
    // Dryers are lit inside.
    const glow = new Mesh(new CylinderGeometry(0.03, 0.03, 0.01, 16), m.warm);
    glow.rotation.x = Math.PI / 2;
    glow.position.set(0, cy + R * 0.7, -0.53);
    group.add(glow);
  }
  const offset = r() * 60;
  const mc: Machine = {
    group, drum, door, glass: new Vector3(0, cy, 0.03), slot, moving: [drum, door, tumble, lamp, ...(water ? [water] : [])], running: false, speed: 0, angle: 0,
    setRunning: (on) => {
      mc.running = on;
      lamp.material = on ? m.led : m.ledOff;
      if (water) water.visible = on && loaded;
    },
    update: (dt, now) => {
      const target = mc.running ? (kind === 'washer' ? washCycle(now, offset) : dryCycle(now, offset)) : 0;
      mc.speed += (target - mc.speed) * Math.min(1, dt * 2.5);
      mc.angle += mc.speed * Math.PI * 2 * dt;
      drum.rotation.z = mc.angle;
      // Carried part way up the side, then it falls: the heap lags the drum and slides back.
      const lean = Math.max(-1.1, Math.min(1.1, mc.speed * 1.6));
      const fast = Math.abs(mc.speed) > 3;
      clothes.rotation.z = fast ? mc.angle : lean + Math.sin(now * 3.1 + offset) * 0.12 * Math.min(1, Math.abs(mc.speed));
      if (fast) clothes.position.set(0, 0, 0);
      if (water) water.position.y = cy - R * 0.55 + Math.sin(now * 2 + offset) * 0.006 * Math.abs(mc.speed);
    },
  };
  mc.setRunning(false);
  return mc;
}

/** One moulded plastic seat with its back, for a row of them on a steel beam. Facing +Z. */
export function seat(colour: number): Group {
  const g = new Group();
  const plastic = plain(colour, 0.38, 0, { envMapIntensity: 0.7 });
  // A dished pan and a back raked a little, both thin rounded shells.
  const pan = slab(0.44, 0.035, 0.42, plastic, 0.016);
  pan.position.set(0, 0.45, 0.02);
  pan.rotation.x = -0.06;
  const back = slab(0.42, 0.36, 0.03, plastic, 0.014);
  back.position.set(0, 0.7, -0.2);
  back.rotation.x = -0.18;
  for (const m of [pan, back]) { m.castShadow = true; m.receiveShadow = true; }
  g.add(pan, back);
  return g;
}

/** A towel, loose from the dryer or folded in three, lying on y = 0; local +Y up. */
export interface Towel extends ItemSpec { fold: (k: number) => void }

export function towel(colour: number): Towel {
  const g = new Group();
  const terry = painted(256, 256, (c) => {
    c.fillStyle = `#${colour.toString(16).padStart(6, '0')}`;
    c.fillRect(0, 0, 256, 256);
    const r = seeded(3);
    for (let i = 0; i < 9000; i++) { c.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.12)'; c.fillRect(r() * 256, r() * 256, 1.5, 1.5); }
    c.fillStyle = 'rgba(255,255,255,0.4)';
    c.fillRect(0, 30, 256, 10);
    c.fillRect(0, 216, 256, 10);
  });
  terry.wrapS = terry.wrapT = RepeatWrapping;
  const cloth = new MeshStandardMaterial({ map: terry, roughness: 1, side: DoubleSide, envMapIntensity: 0.2 });
  // A 0.5 x 0.9 sheet in a grid; folding moves its vertices between two shapes.
  const [W, L, nx, nz] = [0.5, 0.9, 14, 24];
  const geo = new PlaneGeometry(W, L, nx, nz);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  const flatX = Float32Array.from({ length: p.count }, (_, i) => p.getX(i));
  const flatZ = Float32Array.from({ length: p.count }, (_, i) => p.getZ(i));
  const sheet = new Mesh(geo, cloth);
  sheet.castShadow = true;
  sheet.receiveShadow = true;
  g.add(sheet);
  const r = seeded(12);
  const bumps = Array.from({ length: 6 }, () => [(r() - 0.5) * W, (r() - 0.5) * L, 0.03 + r() * 0.05, 0.08 + r() * 0.08]);
  const k3 = 1 / 3;
  const fold = (k: number): void => {
    // Loose: crumpled in a heap. Folded: lengthwise in three, then in half: a neat pad.
    for (let i = 0; i < p.count; i++) {
      const x = flatX[i];
      const z = flatZ[i];
      // Loose heap.
      let ly = 0.004;
      for (const [bx, bz, bh, br] of bumps) ly += bh * Math.exp(-((x - bx) ** 2 + (z - bz) ** 2) / (br * br));
      const lx = x * 0.72 + Math.sin(z * 9) * 0.02;
      const lz = z * 0.55 + Math.sin(x * 11) * 0.02;
      // Folded: x in thirds stacked, z in half stacked.
      const u = (x + W / 2) / W;
      const third = Math.min(2, Math.floor(u * 3));
      const fu = u * 3 - third;
      const fx = (third === 1 ? fu - 0.5 : 0.5 - fu) * (W * k3);
      const v = (z + L / 2) / L;
      const half = v < 0.5 ? 0 : 1;
      const fz = (half ? 1 - v : v) * L - L / 4;
      const layer = third + half * 3;
      const fy = 0.006 + layer * 0.006;
      p.setXYZ(i, lx + (fx - lx) * k, ly + (fy - ly) * k, lz + (fz - lz) * k);
    }
    p.needsUpdate = true;
    geo.computeVertexNormals();
  };
  fold(0);
  return {
    id: 'towel', object: g, zoom: 40, burden: 0.95, shape: { kind: 'box', min: [-0.2, 0, -0.25], max: [0.2, 0.12, 0.25] },
    fold,
    main: grip([0.14, 0.06, 0.12], [-0.3, 0, -1], [0, -1, 0], 'wrap', [0, 1, 0.3]),
    second: grip([-0.14, 0.06, 0.12], [0.3, 0, -1], [0, -1, 0], 'wrap', [0, 1, 0.3]),
    inspect: { right: 0, up: -0.1, forward: 0.34, pitch: 0.5 },
    carry: { right: 0.05, up: -0.2, forward: 0.3, pitch: 0.2 },
  };
}

/** A single striped sock, lying flat: heel bent, toe to +X. */
export function sock(): ItemSpec {
  const g = new Group();
  const knit = painted(128, 256, (c) => {
    c.fillStyle = '#d9cdb8';
    c.fillRect(0, 0, 128, 256);
    const stripes = ['#b43a3a', '#2f5d8c', '#d9a03a', '#3f6a4a'];
    for (let y = 0; y < 256; y += 28) { c.fillStyle = stripes[(y / 28) % 4]; c.fillRect(0, y, 128, 12); }
    for (let i = 0; i < 2000; i++) { c.fillStyle = 'rgba(0,0,0,0.1)'; c.fillRect(Math.random() * 128, Math.random() * 256, 1, 2); }
  });
  const wool = new MeshStandardMaterial({ map: knit, roughness: 1, envMapIntensity: 0.2 });
  // Leg and foot as two flattened tubes meeting at the heel.
  const leg = new Mesh(new CylinderGeometry(0.035, 0.035, 0.2, 16, 1), wool);
  leg.scale.z = 0.35;
  leg.rotation.x = Math.PI / 2;
  leg.rotation.z = Math.PI / 2;
  leg.position.set(-0.1, 0.012, 0);
  const foot = new Mesh(new CylinderGeometry(0.034, 0.03, 0.16, 16, 1), wool);
  foot.scale.z = 0.35;
  foot.rotation.x = Math.PI / 2;
  foot.rotation.z = Math.PI / 2 - 0.5;
  foot.position.set(0.055, 0.012, 0.035);
  const toe = new Mesh(new SphereGeometry(0.03, 12, 8), wool);
  toe.scale.set(1, 0.35, 1);
  toe.position.set(0.12, 0.012, 0.075);
  const heel = new Mesh(new SphereGeometry(0.034, 12, 8), wool);
  heel.scale.set(1, 0.35, 1);
  heel.position.set(-0.005, 0.012, -0.005);
  for (const m of [leg, foot, toe, heel]) { m.castShadow = true; m.receiveShadow = true; }
  g.add(leg, foot, toe, heel);
  return {
    id: 'sock', object: g, zoom: 36, hand: 'R', shape: { kind: 'box', min: [-0.2, 0, -0.04], max: [0.15, 0.025, 0.11] },
    main: grip([-0.16, 0.02, 0.0], [1, 0, 0.2], [0, -1, 0], 'plate', [0, 1, 0]),
    inspect: { right: 0.02, up: 0.04, forward: 0.32, pitch: 1.2, roll: 0.3 },
    carry: { right: 0.16, up: -0.14, forward: 0.26, pitch: 0.6 },
  };
}

/** The neon in the window, seen from behind: tubes for letters, glowing, with no backing. */
export function neon(text: string, sub: string, colour: string, under: string): Mesh {
  const tex = painted(1024, 320, (c) => {
    c.fillStyle = '#000';
    c.fillRect(0, 0, 1024, 320);
    // Seen from inside the shop, so drawn mirrored.
    c.translate(1024, 0);
    c.scale(-1, 1);
    c.textAlign = 'center';
    c.lineJoin = 'round';
    for (const [blur, width, alpha] of [[28, 14, 0.35], [10, 8, 0.6], [0, 4, 1]] as const) {
      c.shadowColor = colour;
      c.shadowBlur = blur;
      c.strokeStyle = blur ? colour : '#fff6fb';
      c.globalAlpha = alpha;
      c.lineWidth = width;
      c.font = 'italic 600 120px "Brush Script MT", "Snell Roundhand", cursive';
      c.strokeText(text, 512, 150);
      c.strokeStyle = blur ? under : '#f0fbff';
      c.font = '600 64px "Avenir Next", Helvetica, Arial';
      c.strokeText(sub, 512, 262);
    }
  });
  const mat = new MeshBasicMaterial({ map: tex, transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
  mat.color.setScalar(1.6);
  const m = new Mesh(new PlaneGeometry(1.6, 0.5), mat);
  m.userData.treatAsOpaque = true;
  return m;
}

/** A drinks machine: a lit front of cans behind glass, buttons and a coin slot. Faces +Z. */
export function vending(m: Shared): { group: Group; glow: MeshStandardMaterial } {
  const g = new Group();
  const [w, h, d] = [0.85, 1.85, 0.75];
  const body = plain(0x8a1f24, 0.35, 0.3, { envMapIntensity: 0.9 });
  g.add(at(slab(w, h, d, body, 0.02), 0, h / 2, -d / 2));
  const glow = new MeshStandardMaterial({ color: 0xf4f8ff, emissive: 0xe8f2ff, emissiveIntensity: 0.5, roughness: 0.6 });
  g.add(at(slab(0.56, 1.25, 0.02, glow, 0.002), -0.1, 1.08, -0.06));
  // Rows of cans on their shelves.
  const r = seeded(5);
  const colours = [0xc8202a, 0x2a5fb0, 0xf2c230, 0x2a9a4a, 0xe8e8e8, 0xf07a20];
  for (let row = 0; row < 5; row++) {
    const y = 0.56 + row * 0.24;
    g.add(at(slab(0.56, 0.01, 0.16, m.chrome, 0.002), -0.1, y, -0.12));
    const c = colours[Math.floor(r() * colours.length)];
    const can = plain(c, 0.25, 0.6, { envMapIntensity: 1 });
    for (let k = 0; k < 6; k++) {
      const cyl = new Mesh(new CylinderGeometry(0.03, 0.03, 0.11, 16), k === 5 && r() < 0.5 ? plain(colours[Math.floor(r() * 6)], 0.25, 0.6) : can);
      cyl.position.set(-0.33 + k * 0.092, y + 0.06, -0.1);
      g.add(cyl);
    }
  }
  g.add(at(slab(0.6, 1.3, 0.01, m.glass, 0.002), -0.1, 1.08, 0.0));
  // The panel at the side: buttons, the coin slot and the flap where a can comes out.
  g.add(at(slab(0.18, 1.25, 0.02, m.dark, 0.004), 0.3, 1.08, 0.0));
  for (let i = 0; i < 6; i++) g.add(at(slab(0.06, 0.035, 0.012, m.chrome, 0.004), 0.3, 1.5 - i * 0.07, 0.016));
  g.add(at(slab(0.04, 0.07, 0.012, m.chrome, 0.004), 0.3, 0.95, 0.016));
  g.add(at(slab(0.5, 0.16, 0.03, m.dark, 0.01), -0.1, 0.26, 0.0));
  const flap = new Mesh(new PlaneGeometry(0.46, 0.12), plain(0x111111, 0.3));
  g.add(at(flap, -0.1, 0.26, 0.016));
  return { group: g, glow };
}

/** A pinned notice on cork: a sheet with drawn content, a coloured pin. Faces +Z. */
export function notice(w: number, h: number, draw: (c: CanvasRenderingContext2D, W: number, H: number) => void, pin: number, tilt: number): Group {
  const g = new Group();
  const W2 = Math.round(w * 1600);
  const H2 = Math.round(h * 1600);
  const tex = painted(W2, H2, (c) => draw(c, W2, H2));
  const sheet = new Mesh(new PlaneGeometry(w, h), new MeshStandardMaterial({ map: tex, roughness: 0.9, envMapIntensity: 0.3 }));
  sheet.rotation.z = tilt;
  sheet.position.z = 0.002;
  sheet.receiveShadow = true;
  const head = new Mesh(new SphereGeometry(0.008, 10, 8), plain(pin, 0.3));
  head.position.set(0, h / 2 - 0.015, 0.008);
  g.add(sheet, head);
  return g;
}

/** A plastic laundry basket, open at the top. */
export function basket(colour: number): Group {
  const g = new Group();
  const pts = [[0, 0], [0.2, 0], [0.21, 0.01], [0.24, 0.28], [0.245, 0.29]].map(([x, y]) => new Vector2(x, y));
  const shell = new Mesh(new LatheGeometry(pts, 4, Math.PI / 4), plain(colour, 0.45, 0, { side: DoubleSide }));
  shell.scale.set(1.35, 1, 0.95);
  shell.castShadow = true;
  shell.receiveShadow = true;
  g.add(shell);
  const rim = new Mesh(new TorusGeometry(0.245, 0.012, 6, 4, Math.PI * 2), plain(colour, 0.45));
  rim.rotation.set(Math.PI / 2, 0, Math.PI / 4);
  rim.scale.set(1.35, 0.95, 1);
  rim.position.y = 0.29;
  g.add(rim);
  return g;
}

/** A fluorescent fitting: a white tray with a glowing diffuser. */
export function tube(length: number, metal: MeshStandardMaterial, diffuser: MeshStandardMaterial): Group {
  const g = new Group();
  g.add(at(slab(length, 0.05, 0.16, metal, 0.01), 0, 0.025, 0));
  g.add(at(slab(length - 0.04, 0.02, 0.12, diffuser, 0.008), 0, -0.004, 0));
  const ends = rod(0.004, 0.25, metal);
  g.add(at(ends, -length / 2 + 0.1, 0.17, 0), at(rod(0.004, 0.25, metal), length / 2 - 0.1, 0.17, 0));
  return g;
}

