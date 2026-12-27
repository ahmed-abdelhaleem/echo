import {
  AdditiveBlending, BoxGeometry, SphereGeometry, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Euler, ExtrudeGeometry, Float32BufferAttribute, Group, LatheGeometry,
  Matrix4, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, Quaternion, Raycaster, ShaderMaterial, Shape, ShapeGeometry, SRGBColorSpace,
  TorusGeometry, Vector2, Vector3, type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp } from '../character/clips';
import { seeded } from '../world/models';

/**
 * Body styles. `old` is Noor's: small, upright and a little worn. `cruiser` is an old white
 * desert pick-up, tall on its wheels, with a single cab and an open bed. `microbus` is the
 * fourteen-seat shared taxi of Egyptian towns: one long box of windows, a rack on the roof
 * and a band of colour along its side. `tuktuk` is the three-wheeled auto-rickshaw of Siwa's
 * streets: a pressed-steel cab under a canvas roof, one steered wheel in front, the driver on
 * a saddle in the middle and a bench for two behind. `bus` is a city bus as Stockholm runs them:
 * 12 m long, a flat upright front, a long row of windows and a band of black glass, in the
 * colour given (red, or blue for the trunk lines); traffic only, with no inside to sit in.
 * None is in `TRAFFIC_KINDS`: a place names them itself.
 */
export type CarKind = 'hatch' | 'estate' | 'van' | 'saloon' | 'old' | 'cruiser' | 'microbus' | 'tuktuk' | 'bus';
export const TRAFFIC_KINDS: CarKind[] = ['hatch', 'estate', 'van', 'saloon', 'hatch', 'old'];

/** A car's body: what it looks like, with nothing about how it moves. Faces +Z, wheels on y = 0. */
export interface CarModel {
  object: Object3D;
  /** The part on springs, tilted by `lean`. */
  body: Object3D;
  kind: CarKind;
  length: number;
  width: number;
  wheelBase: number;
  track: number;
  radius: number;
  /** Roll the wheels by a distance in metres and turn the front ones (and the steering wheel) by an angle, positive right. */
  roll(distance: number, steer: number): void;
  lights(on: boolean): void;
  brake(on: boolean): void;
  indicate(left: boolean, right: boolean): void;
  /** Open a front door, 0..1. */
  door(side: 'driver' | 'passenger', amount: number): void;
  /** Body roll (right side down) and pitch (nose up) on the springs, radians, and bounce in metres. */
  lean(roll: number, pitch: number, lift: number): void;
  /** Seat points in the body's own space: where the hips rest. Driver sits on the left, +X. */
  seats: { driver: Vector3; passenger: Vector3 };
  /** Where the ankles rest in the footwells, body space. */
  feet: { driver: { L: Vector3; R: Vector3 }; passenger: { L: Vector3; R: Vector3 } };
  /** Turn of the steering wheel now, radians, positive anticlockwise as the driver sees it. */
  readonly wheelTurn: number;
  /**
   * World palm frame for a hand on the steering wheel's rim at `angle` (radians in the
   * wheel's plane, 0 toward the driver's left), lifted `lift` metres off it toward her.
   */
  rim(angle: number, lift: number, out: Matrix4): Matrix4;
  /** World palm frame for a hand on a front door's handle, outside, or on its pull inside. */
  handle(side: 'driver' | 'passenger', inside: boolean, out: Matrix4): Matrix4;
  /** Seat or foot point from body space to world space. */
  toWorld(local: Vector3, out: Vector3): Vector3;
}

/** Shape of each body style, in metres. u runs along the car from its middle, forward positive. */
interface Spec {
  len: number;
  width: number;
  r: number;
  /** Axles from the front and rear ends. */
  axleF: number;
  axleR: number;
  /** Height of the bonnet's front edge and at the foot of the screen. */
  noseY: number;
  bonnet: number;
  cowl: number;
  roofY: number;
  roofF: number;
  roofR: number;
  /** Where the rear glass meets the body. */
  rearTop: [number, number];
  /** Upper corner of the tail, and how far in from the tail it is. */
  tailY: number;
  tailIn: number;
  /** Saloons: a boot lid at this height behind the rear glass. */
  deck?: number;
  /** Curve of the windscreen, 0 straight. */
  bulge: number;
  rearBulge: number;
  /** Inward lean of the glasshouse and narrowing of the ends. */
  tumble: number;
  ends: number;
  pillarB: number;
  rearWindow: boolean;
  cPillar: number;
  hipY: number;
  round: boolean;
  chrome: boolean;
  /** Underside of the body above the road; 0.27 if left out. Trucks stand higher. */
  sill?: number;
  /** Cabin floor; 0.42 if left out. */
  floor?: number;
  /** A level line under the windows, for bodies whose tail is lower than their waist. */
  belt?: number;
  /** An open load bed behind the cab: its floor in the side profile (the finished floor lies a bevel, 9 cm, above it) and the top of its sides. */
  bed?: { floor: number; top: number };
  /** Tyre width; 0.2 if left out. */
  tyre?: number;
  /** Years of sun and dust: chalky paint, steel wheels, cloth seats gone brown. `old` always is. */
  worn?: boolean;
  /** A rack on the roof. `old` always has one. */
  rack?: boolean;
  /** No bench behind the front seats. A `van` never has one. */
  noBench?: boolean;
  /** Uprights dividing the long side window into this many panes. */
  panes?: number;
  /** A band of this colour along each side under the windows. */
  band?: number;
  /** A short, upright nose with square lamps. `round` bodies have the short nose already. */
  blunt?: boolean;
}

const SPECS: Record<Exclude<CarKind, 'tuktuk'>, Spec> = {
  hatch: { len: 4.0, width: 1.74, r: 0.31, axleF: 0.8, axleR: 0.78, noseY: 0.74, bonnet: 0.9, cowl: 0.76, roofY: 1.38, roofF: -0.18, roofR: -1.24, rearTop: [-1.86, 0.92], tailY: 0.93, tailIn: 0.27, bulge: 0.12, rearBulge: 0.08, tumble: 0.2, ends: 0.11, pillarB: -0.3, rearWindow: true, cPillar: 0.3, hipY: 0.46, round: false, chrome: false },
  estate: { len: 4.45, width: 1.76, r: 0.32, axleF: 0.86, axleR: 0.92, noseY: 0.72, bonnet: 0.88, cowl: 0.9, roofY: 1.42, roofF: -0.05, roofR: -1.98, rearTop: [-2.1, 0.96], tailY: 0.96, tailIn: 0.14, bulge: 0.1, rearBulge: 0.02, tumble: 0.18, ends: 0.09, pillarB: -0.22, rearWindow: true, cPillar: 0.16, hipY: 0.46, round: false, chrome: false },
  van: { len: 4.25, width: 1.8, r: 0.32, axleF: 0.8, axleR: 0.86, noseY: 0.8, bonnet: 0.98, cowl: 1.12, roofY: 1.78, roofF: 0.42, roofR: -2.04, rearTop: [-2.06, 1.0], tailY: 1.0, tailIn: 0.1, bulge: 0.16, rearBulge: 0, tumble: 0.08, ends: 0.06, pillarB: -0.1, rearWindow: false, cPillar: 0, hipY: 0.58, round: false, chrome: false },
  saloon: { len: 4.5, width: 1.76, r: 0.32, axleF: 0.9, axleR: 0.98, noseY: 0.7, bonnet: 0.86, cowl: 0.92, roofY: 1.4, roofF: 0.02, roofR: -0.96, rearTop: [-1.5, 0.97], tailY: 0.97, tailIn: 0.2, deck: 0.97, bulge: 0.12, rearBulge: 0.1, tumble: 0.2, ends: 0.1, pillarB: -0.22, rearWindow: true, cPillar: 0.18, hipY: 0.45, round: false, chrome: false },
  // A Land Cruiser 70 pick-up in all but name: about 5 m long, 1.9 m to the roof, on tall tyres.
  cruiser: {
    len: 5.0, width: 1.78, r: 0.37, axleF: 0.8, axleR: 1.2, noseY: 1.08, bonnet: 1.19, cowl: 1.24, roofY: 1.9, roofF: 0.92, roofR: -0.25, rearTop: [-0.31, 1.26], tailY: 0.92, tailIn: 0.1,
    bulge: 0.03, rearBulge: 0, tumble: 0.06, ends: 0.04, pillarB: 0.2, rearWindow: false, cPillar: 0, hipY: 0.8, round: true, chrome: true,
    sill: 0.4, floor: 0.62, belt: 1.24, bed: { floor: 0.92, top: 1.36 }, tyre: 0.25, worn: true, noBench: true, blunt: true,
  },
  // A HiAce-like microbus: 4.7 m, nearly 2 m tall, a short sloping nose and glass all the way back.
  microbus: {
    len: 4.7, width: 1.7, r: 0.33, axleF: 0.92, axleR: 1.06, noseY: 0.97, bonnet: 1.05, cowl: 1.93, roofY: 1.93, roofF: 1.42, roofR: -2.2, rearTop: [-2.27, 1.1], tailY: 1.1, tailIn: 0.07,
    bulge: 0.1, rearBulge: 0, tumble: 0.07, ends: 0.05, pillarB: -0.06, rearWindow: true, cPillar: 0.1, hipY: 0.7, round: false, chrome: false,
    sill: 0.3, floor: 0.5, belt: 1.08, tyre: 0.21, worn: true, rack: true, panes: 3, band: 0x1f5fa8, blunt: true,
  },
  // A low-floor city bus: 12 m, 2.55 m wide, 3 m to the roof, the screen almost upright over a short nose.
  bus: {
    len: 12.0, width: 2.55, r: 0.5, axleF: 2.7, axleR: 3.4, noseY: 0.95, bonnet: 1.05, cowl: 5.84, roofY: 3.0, roofF: 5.74, roofR: -5.85, rearTop: [-5.95, 1.35], tailY: 1.35, tailIn: 0.05,
    bulge: 0.04, rearBulge: 0, tumble: 0.02, ends: 0.03, pillarB: 3.6, rearWindow: true, cPillar: 0.1, hipY: 0.9, round: false, chrome: false,
    sill: 0.32, floor: 0.4, belt: 1.12, tyre: 0.3, noBench: true, panes: 7, blunt: true,
  },
  old: { len: 3.62, width: 1.56, r: 0.3, axleF: 0.64, axleR: 0.62, noseY: 0.8, bonnet: 0.9, cowl: 0.8, roofY: 1.46, roofF: 0.34, roofR: -1.6, rearTop: [-1.74, 0.95], tailY: 0.95, tailIn: 0.08, bulge: 0.03, rearBulge: 0.0, tumble: 0.1, ends: 0.05, pillarB: -0.32, rearWindow: true, cPillar: 0.14, hipY: 0.5, round: true, chrome: true },
};

const m4 = new Matrix4();
const q1 = new Quaternion();
const e1 = new Euler();
const v1 = new Vector3();
const v2 = new Vector3();

/** Pieces of one car, gathered per material and merged so each material draws once. */
class Parts {
  private readonly list: BufferGeometry[] = [];
  add(g: BufferGeometry, x = 0, y = 0, z = 0, colour = 0xffffff, rx = 0, ry = 0, rz = 0): this {
    const s = g.index ? g.toNonIndexed() : g.clone();
    for (const n of Object.keys(s.attributes)) if (n !== 'position' && n !== 'normal' && n !== 'color') s.deleteAttribute(n);
    if (!s.attributes.normal) s.computeVertexNormals();
    s.applyMatrix4(m4.compose(v1.set(x, y, z), q1.setFromEuler(e1.set(rx, ry, rz)), v2.set(1, 1, 1)));
    if (!s.attributes.color) {
      const c = new Color(colour);
      const n = s.attributes.position.count;
      const a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
      s.setAttribute('color', new Float32BufferAttribute(a, 3));
    }
    this.list.push(s);
    return this;
  }
  box(w: number, h: number, d: number, x: number, y: number, z: number, colour = 0xffffff, bevel = 0.01, rx = 0, ry = 0, rz = 0): this {
    return this.add(bevel > 0 && round > 0 ? new RoundedBoxGeometry(w, h, d, round, Math.min(bevel, w / 2.01, h / 2.01, d / 2.01)) : new BoxGeometry(w, h, d), x, y, z, colour, rx, ry, rz);
  }
  get empty(): boolean { return this.list.length === 0; }
  geometry(): BufferGeometry { return mergeGeometries(this.list)!; }
  mesh(m: Material, shadow = false): Mesh {
    const mesh = new Mesh(this.geometry(), m);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    return mesh;
  }
}

// Shared by every car so a street of them costs a handful of materials.
const paintM = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.45, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.3 });
/** Noor's car: older paint, dull and a little chalky, seen from inside too. */
const wornM = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15, clearcoat: 0.35, clearcoatRoughness: 0.35, envMapIntensity: 0.9, side: DoubleSide });
const darkGlass = new MeshPhysicalMaterial({ color: 0x0a0d11, roughness: 0.04, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.8 });
/** Clear enough to see who sits inside, with the sky still sliding over it. */
const clearGlass = new MeshStandardMaterial({ color: 0x1b2428, roughness: 0.03, metalness: 0.0, transparent: true, opacity: 0.32, envMapIntensity: 2.2, depthWrite: false });
const trimM = new MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15, envMapIntensity: 0.8 });
const chromeM = new MeshStandardMaterial({ color: 0xd6d9dc, roughness: 0.16, metalness: 1, envMapIntensity: 1.4 });
const wheelM = new MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.35, envMapIntensity: 0.9 });
const cabinM = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, envMapIntensity: 0.4 });
const blinkM = new MeshStandardMaterial({ color: 0x331800, emissive: 0xff8a10, emissiveIntensity: 6 });
const headOff = new MeshStandardMaterial({ color: 0xd8dde2, roughness: 0.08, metalness: 0.2, emissive: 0xfff2dc, emissiveIntensity: 0.05, envMapIntensity: 1.6 });
const tailOff = new MeshStandardMaterial({ color: 0x5a0805, roughness: 0.2, metalness: 0.1, emissive: 0xff1a0e, emissiveIntensity: 0.25, envMapIntensity: 1.2 });

/** A tyre on a wheel, turning about X: one mesh in vertex colours. Old cars have steel wheels and a chrome cap. */
const wheels = new Map<string, BufferGeometry>();
function wheelGeometry(r: number, w: number, steel: boolean): BufferGeometry {
  const key = `${r}${w}${steel}${round}`;
  const cached = wheels.get(key);
  if (cached) return cached;
  const p = new Parts();
  if (round === 0) {
    // Far off: a dark drum with a pale hub is all anybody sees.
    p.add(new CylinderGeometry(r, r, w, 10), 0, 0, 0, 0x121214, 0, 0, Math.PI / 2);
    for (const side of [-1, 1]) p.add(new CylinderGeometry(r * 0.55, r * 0.55, 0.01, 8), side * (w / 2 + 0.002), 0, 0, steel ? 0x3a3d40 : 0x8d9297, 0, 0, Math.PI / 2);
    const g = p.geometry();
    wheels.set(key, g);
    return g;
  }
  const rim = r * (steel ? 0.62 : 0.68);
  const section: Vector2[] = [];
  for (let i = 0; i <= 12; i++) {
    const a = -Math.PI / 2 + (i / 12) * Math.PI;
    section.push(new Vector2(r - 0.045 + Math.cos(a) * 0.045, Math.sin(a) * (w / 2)));
  }
  section.unshift(new Vector2(rim, -w / 2 + 0.01));
  section.push(new Vector2(rim, w / 2 - 0.01));
  p.add(new LatheGeometry(section, round === 1 ? 16 : 28), 0, 0, 0, 0x121214, 0, 0, Math.PI / 2);
  for (const side of [-1, 1]) {
    p.add(new CylinderGeometry(rim, rim, 0.01, round === 1 ? 14 : 24), side * (w / 2 - 0.05), 0, 0, steel ? 0x2b2d30 : 0x1c1d20, 0, 0, Math.PI / 2);
    p.add(new CylinderGeometry(rim + 0.004, rim + 0.004, 0.03, round === 1 ? 14 : 24, 1, true), side * (w / 2 - 0.035), 0, 0, steel ? 0x3a3d40 : 0x9aa0a6, 0, 0, Math.PI / 2);
    if (steel) {
      // Painted steel with round holes, and a domed chrome cap.
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        p.add(new CylinderGeometry(0.022, 0.022, 0.012, 10), side * (w / 2 - 0.04), Math.cos(a) * rim * 0.68, Math.sin(a) * rim * 0.68, 0x0b0b0c, 0, 0, Math.PI / 2);
      }
      // A pressed ring round the dish, and a domed cap that catches the light.
      p.add(new TorusGeometry(rim * 0.86, 0.012, 5, 24), side * (w / 2 - 0.045), 0, 0, 0x4a4c4f, 0, Math.PI / 2, 0);
      p.add(new SphereGeometry(r * 0.3, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.35, 1), side * (w / 2 - 0.05), 0, 0, 0xd9dcdf, 0, 0, -side * Math.PI / 2);
    } else {
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        p.add(new BoxGeometry(0.02, rim * 0.95, r * 0.16).translate(0, rim * 0.5, 0), side * (w / 2 - 0.03), 0, 0, 0xa8adb2, a, 0, 0);
      }
      p.add(new CylinderGeometry(r * 0.16, r * 0.18, 0.03, 16), side * (w / 2 - 0.025), 0, 0, 0x8d9297, 0, 0, Math.PI / 2);
    }
  }
  const g = p.geometry();
  wheels.set(key, g);
  return g;
}

/** Half a tube over a wheel, axis along X, facing in: the dark well seen through an arch. */
function well(r: number, w: number): BufferGeometry {
  const g = new CylinderGeometry(r, r, w, 18, 1, true, 0, Math.PI).scale(1, 1, -1);
  const n = g.attributes.normal.array as Float32Array;
  for (let i = 0; i < n.length; i++) n[i] = -n[i];
  return g;
}

const beamM = new ShaderMaterial({
  transparent: true, depthWrite: false, blending: AdditiveBlending,
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
  fragmentShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      // A soft pool of light on the road a few metres ahead: two lamps that widen and merge, fading out by ten metres.
      float y = vUv.y;
      float spread = 0.1 + 0.36 * y;
      float d = abs( vUv.x - 0.5 ) / spread;
      float a = exp( - d * d * 2.4 ) * smoothstep( 0.0, 0.1, y ) * pow( 1.0 - y, 2.0 ) * ( 0.45 + 0.9 * smoothstep( 0.0, 0.3, y ) );
      gl_FragColor = vec4( vec3( 1.0, 0.92, 0.78 ) * a * 0.12, 1.0 );
    }`,
});
const beamG = new PlaneGeometry(4.6, 9).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0, 4.5);

// A soft dark patch under each car grounds it where the sun's shadow does not reach.
const contactM = new ShaderMaterial({
  transparent: true, depthWrite: false,
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
  fragmentShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vec2 d = abs( vUv - 0.5 ) * 2.0;
      float a = ( 1.0 - smoothstep( 0.5, 1.0, d.x ) ) * ( 1.0 - smoothstep( 0.7, 1.0, d.y ) );
      gl_FragColor = vec4( 0.0, 0.0, 0.0, a * 0.6 );
    }`,
});

/** Every number plate on one canvas, so plates of all cars share a material. */
const PLATES = 32;
let plateM: MeshStandardMaterial | null = null;
function plates(): MeshStandardMaterial {
  if (plateM) return plateM;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const c = canvas.getContext('2d')!;
  const r = seeded(4242);
  const letters = 'ABCDEFGHJKLMNPRSTVWXY';
  for (let i = 0; i < PLATES; i++) {
    const x = (i % 2) * 256;
    const y = Math.floor(i / 2) * 64;
    c.fillStyle = '#ece9dc';
    c.fillRect(x + 2, y + 4, 252, 56);
    c.fillStyle = '#1d3f8f';
    c.fillRect(x + 2, y + 4, 26, 56);
    c.fillStyle = '#f2d24a';
    c.beginPath();
    c.arc(x + 15, y + 22, 6, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#1a1a1a';
    c.font = 'bold 40px "Arial Narrow", Arial, sans-serif';
    c.textBaseline = 'middle';
    const pick = (): string => letters[Math.floor(r() * letters.length)];
    // Harbor plates: two letters, two numbers, three letters.
    c.fillText(`${i === 0 ? 'HR' : pick() + pick()}${10 + Math.floor(r() * 89)} ${i === 0 ? 'NOR' : pick() + pick() + pick()}`, x + 36, y + 34);
    c.strokeStyle = '#2a2a2a';
    c.lineWidth = 2;
    c.strokeRect(x + 3, y + 5, 250, 54);
  }
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  plateM = new MeshStandardMaterial({ map: t, roughness: 0.4, metalness: 0.1, envMapIntensity: 0.8 });
  return plateM;
}

function plateGeometry(index: number): BufferGeometry {
  const g = new PlaneGeometry(0.5, 0.11);
  const uv = g.attributes.uv;
  const u0 = (index % 2) * 0.5;
  const v0 = 1 - (Math.floor(index / 2) + 1) / 16;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * 0.5 + (uv.getX(i) - 0.5) * -0.01, v0 + 0.0625 * (0.06 + uv.getY(i) * 0.88));
  return g;
}

/** Corner segments of rounded boxes for the car being built: cars far off in traffic get fewer. */
let round = 2;

/** Extrude a side profile across the width, front toward +Z. */
function across(s: Shape, w: number, bevel: number, steps = 4, curves = 12, depthSteps = 1): BufferGeometry {
  const g = new ExtrudeGeometry(s, { depth: w - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: steps, curveSegments: curves, steps: depthSteps });
  g.translate(0, 0, -(w - bevel * 2) / 2);
  g.rotateY(-Math.PI / 2);
  return g;
}

/** Narrow a body toward its nose and tail and toward its roof, as real bodies are. */
function shapeBody(g: BufferGeometry, h: number, ends: number, inward: (y: number) => number): BufferGeometry {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const z = p.getZ(i);
    const end = clamp((Math.abs(z) - (h - 0.75)) / 0.75, 0, 1);
    p.setX(i, p.getX(i) * (1 - ends * end * end) * inward(y));
  }
  return g;
}

/** Keep only the triangles a test accepts, judged by their middle and their facing. */
function keepWhere(g: BufferGeometry, test: (x: number, y: number, z: number, nx: number, ny: number, nz: number) => boolean): BufferGeometry {
  const src = (g.index ? g.toNonIndexed() : g).attributes.position.array as Float32Array;
  const out: number[] = [];
  for (let i = 0; i < src.length; i += 9) {
    const ax = src[i + 3] - src[i];
    const ay = src[i + 4] - src[i + 1];
    const az = src[i + 5] - src[i + 2];
    const bx = src[i + 6] - src[i];
    const by = src[i + 7] - src[i + 1];
    const bz = src[i + 8] - src[i + 2];
    let nx = ay * bz - az * by;
    let ny = az * bx - ax * bz;
    let nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    if (test((src[i] + src[i + 3] + src[i + 6]) / 3, (src[i + 1] + src[i + 4] + src[i + 7]) / 3, (src[i + 2] + src[i + 5] + src[i + 8]) / 3, nx, ny, nz)) for (let k = 0; k < 9; k++) out.push(src[i + k]);
  }
  const r = new BufferGeometry();
  r.setAttribute('position', new Float32BufferAttribute(out, 3));
  return r;
}

/**
 * Road dirt: sills and the paint behind each wheel a shade darker and browner, a little
 * patchy, so a body does not look fresh from the factory. Writes vertex colours.
 */
function grime(g: BufferGeometry, tone: Color, amount: number, rnd: () => number): BufferGeometry {
  const p = g.attributes.position;
  const a = new Float32Array(p.count * 3);
  const dirt = new Color(0x3b342a);
  const c = new Color();
  const wobble = rnd() * 10;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const z = p.getZ(i);
    const low = clamp((0.62 - y) / 0.34, 0, 1);
    const k = amount * low * low * (0.75 + 0.25 * Math.sin(z * 7 + wobble));
    c.copy(tone).lerp(dirt, k);
    a[i * 3] = c.r;
    a[i * 3 + 1] = c.g;
    a[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new Float32BufferAttribute(a, 3));
  return g;
}

/** Grow a convex outline by d. */
function inflate(poly: [number, number][], d: number): [number, number][] {
  let area = 0;
  for (let i = 0; i < poly.length; i++) { const [a, b] = poly[i]; const [c, e] = poly[(i + 1) % poly.length]; area += a * e - c * b; }
  const s = area > 0 ? 1 : -1;
  return poly.map((p, i) => {
    const a = poly[(i + poly.length - 1) % poly.length];
    const b = poly[(i + 1) % poly.length];
    const n1 = [s * (p[1] - a[1]), -s * (p[0] - a[0])];
    const n2 = [s * (b[1] - p[1]), -s * (b[0] - p[0])];
    const l1 = Math.hypot(n1[0], n1[1]) || 1;
    const l2 = Math.hypot(n2[0], n2[1]) || 1;
    const nx = n1[0] / l1 + n2[0] / l2;
    const ny = n1[1] / l1 + n2[1] / l2;
    const l = Math.hypot(nx, ny) || 1;
    const k = d / Math.max((nx / l) * (n1[0] / l1) + (ny / l) * (n1[1] / l1), 0.4);
    return [p[0] + (nx / l) * k, p[1] + (ny / l) * k] as [number, number];
  });
}

const inside = (poly: [number, number][], u: number, y: number): boolean => {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && u < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};

/** u where a quadratic curve from a over c to b reaches height y. */
function curveU(a: [number, number], c: [number, number], b: [number, number], y: number): number {
  let lo = 0;
  let hi = 1;
  const yAt = (t: number): number => (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1];
  const up = b[1] > a[1];
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if ((yAt(m) < y) === up) lo = m; else hi = m; }
  const t = (lo + hi) / 2;
  return (1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0];
}

export interface CarOptions {
  /** Leave out the interior and opening doors, for traffic and parked cars. */
  simple?: boolean;
  kind?: CarKind;
  /** Index on the shared plate sheet (Harbor's, British in style); null for none, where a place hangs its own. */
  plate?: number | null;
  /**
   * Whose plates: Harbor's shared sheet (left out), or `egypt`: a white plate with a pale blue
   * band saying EGYPT and مصر over Arabic numerals and letters, drawn for this car alone from
   * `plate` (or the seed) and freed with the place like the rest of the car.
   */
  plates?: 'harbor' | 'egypt';
  /** A plain version for cars seen from afar: a few hundred triangles, no small parts. */
  far?: boolean;
}

/** Build a car. `seed` varies the length a little and picks the plate. */
export function carModel(color: number, seed: number, simpleOrOptions: boolean | CarOptions = true): CarModel {
  const o: CarOptions = typeof simpleOrOptions === 'boolean' ? { simple: simpleOrOptions } : simpleOrOptions;
  const simple = o.simple ?? true;
  const kind: CarKind = o.kind ?? (simple ? TRAFFIC_KINDS[seed % TRAFFIC_KINDS.length] : 'old');
  if (kind === 'tuktuk') return tuktukModel(color, seed, simple, o.far ?? false);
  const sp = SPECS[kind];
  const rnd = seeded(seed * 31 + 7);
  const len = sp.len + (kind === 'old' ? 0 : (rnd() - 0.5) * 0.16);
  const width = sp.width;
  const h = len / 2;
  const radius = sp.r;
  const worn = sp.worn ?? kind === 'old';
  const axles = [-h + sp.axleR, h - sp.axleF];
  const b = 0.09;
  const b2 = 0.05;
  const sill = sp.sill ?? 0.27;
  /** How much higher than a car this body stands: bumpers, strips and plates go up with it. */
  const raised = sill - 0.27;
  const arch = radius + 0.07;
  const nose = h - b;
  const tail = -h + b;
  const paint = new Parts();
  const trim = new Parts();
  const glass = new Parts();
  const cabin = new Parts();
  const chrome = new Parts();
  const lamps = new Parts();
  const tails = new Parts();
  const blinkL = new Parts();
  const blinkR = new Parts();
  const tone = new Color(color);
  const body = new Group();
  const inner = new Group();
  body.position.y = 0.4;
  inner.position.y = -0.4;
  body.add(inner);
  const far = simple && (o.far ?? false);
  round = far ? 0 : simple ? 1 : 2;
  const object = new Group();
  object.name = `car ${kind}`;
  object.userData.car = true;
  object.add(body);

  // Where the cabin opens up in the detailed car: from behind the front arch to behind the rear seat.
  const doorFront = axles[1] - arch - b - 0.06;
  const cabinRear = Math.max(axles[0] + arch + b + 0.06, sp.roofR + 0.25);
  const floorY = sp.floor ?? 0.42;
  const cowl = Math.max(sp.cowl, doorFront + b + 0.04);
  const rearCorner: [number, number] = [tail + sp.tailIn, sp.tailY];
  /** Height of the body's top line along the cabin. */
  const beltAt = (u: number): number => sp.belt ?? sp.bonnet + ((rearCorner[1] - sp.bonnet) * (cowl - u)) / (cowl - rearCorner[0]);
  /** Where the cab's back wall drops to the load bed. */
  const bedFront = sp.rearTop[0] - 0.06;

  // Side profile, front at +u: sills, arches, bonnet, then the tail.
  const lower = new Shape().moveTo(tail + 0.1, sill + b);
  const lip = Math.asin((sill + b - radius) / (arch + b));
  for (const x of axles) {
    lower.lineTo(x - (arch + b) * Math.cos(lip), sill + b);
    lower.absarc(x, radius, arch + b, Math.PI - lip, lip, true);
  }
  if (sp.blunt) {
    // An upright, flat face: up from the valance, square to the bonnet's edge.
    lower.lineTo(nose - 0.1, sill + b)
      .quadraticCurveTo(nose, sill + b, nose, sill + b + 0.1)
      .lineTo(nose, sp.noseY - 0.05)
      .quadraticCurveTo(nose, sp.noseY + 0.07, nose - 0.13, sp.noseY + 0.08)
      .lineTo(cowl, sp.bonnet);
  } else {
    lower.lineTo(nose - 0.2, sill + b)
      .quadraticCurveTo(nose + 0.02, sill + b + 0.01, nose, (sill + sp.noseY) / 2 + 0.05)
      .quadraticCurveTo(nose - 0.02, sp.noseY, nose - (sp.round ? 0.12 : 0.4), sp.noseY + 0.08)
      .lineTo(cowl, sp.bonnet);
  }
  if (!simple) {
    // The cabin: the doors close this opening at the sides.
    lower.lineTo(doorFront + b, beltAt(doorFront + b)).lineTo(doorFront + b, floorY - b).lineTo(cabinRear - b, floorY - b).lineTo(cabinRear - b, beltAt(cabinRear - b));
  }
  if (sp.bed) lower.lineTo(bedFront, beltAt(bedFront)).lineTo(bedFront, sp.bed.floor).lineTo(rearCorner[0], sp.bed.floor);
  else if (sp.deck) lower.lineTo(sp.rearTop[0], sp.deck).lineTo(rearCorner[0], sp.deck);
  else lower.lineTo(rearCorner[0], rearCorner[1]);
  lower.quadraticCurveTo(tail + 0.03, rearCorner[1], tail, 0.66).quadraticCurveTo(tail - 0.03, sill + b + 0.02, tail + 0.1, sill + b);
  const top = (y: number): number => 1 - 0.05 * clamp((y - 0.62) / 0.3, 0, 1);
  const shell = toCreasedNormals(shapeBody(across(lower, width, b, far ? 1 : simple ? 3 : 6, far ? 4 : simple ? 10 : 24), h, sp.ends, top), 0.7);
  paint.add(grime(shell, tone, worn ? 0.38 : 0.18, rnd), 0, 0, 0, tone.getHex());

  // Glasshouse: a solid in paint for traffic, an open frame with real glass for Noor's car.
  const gw = width - 0.16;
  const base: [number, number] = [cowl + 0.02, beltAt(cowl) - 0.04];
  const screenCtl: [number, number] = [(base[0] + sp.roofF) / 2 + sp.bulge * 0.5, (base[1] + sp.roofY) / 2 + sp.bulge];
  const roofFront: [number, number] = [sp.roofF, sp.roofY];
  const roofRear: [number, number] = [sp.roofR, sp.roofY];
  const rearCtl: [number, number] = [(sp.roofR + sp.rearTop[0]) / 2 - sp.rearBulge * 0.6, (sp.roofY + sp.rearTop[1]) / 2 + sp.rearBulge];
  const house = new Shape().moveTo(base[0], base[1])
    .quadraticCurveTo(screenCtl[0], screenCtl[1], roofFront[0], roofFront[1]).lineTo(roofRear[0], roofRear[1])
    .quadraticCurveTo(rearCtl[0], rearCtl[1], sp.rearTop[0], sp.rearTop[1]).lineTo(base[0], base[1]);
  const taper = (y: number): number => top(y) * (1 - sp.tumble * clamp((y - 0.9) / (sp.roofY - 0.9), 0, 1));
  const halfAt = (y: number, z: number): number => {
    const end = clamp((Math.abs(z) - (h - 0.75)) / 0.75, 0, 1);
    return (gw / 2) * taper(y) * (1 - sp.ends * end * end);
  };
  // Side windows, as seen: the pillars are what is left of the glasshouse around them.
  const yb = beltAt(sp.pillarB) + 0.05;
  const yt = sp.roofY - 0.08;
  const frontEdge = (y: number): number => curveU(base, screenCtl, roofFront, y) - 0.09;
  const rearEdge = (y: number): number => curveU(roofRear, rearCtl, sp.rearTop, y) + sp.cPillar;
  const front: [number, number][] = [[sp.pillarB + 0.04, yb]];
  for (let k = 0; k <= 4; k++) { const y = yb + ((yt - yb) * k) / 4; front.push([frontEdge(y), y]); }
  front.push([sp.pillarB + 0.04, yt]);
  const rearYb = Math.max(yb, sp.rearTop[1] + 0.06);
  const rear: [number, number][] = sp.rearWindow ? [[sp.pillarB - 0.04, rearYb], [sp.pillarB - 0.04, yt], [rearEdge(yt), yt], [rearEdge((yt + rearYb) / 2), (yt + rearYb) / 2], [rearEdge(rearYb), rearYb]] : [];
  const holes = [front, rear].filter((p) => p.length > 0);
  if (!simple) for (const p of holes) house.holes.push(new Shape(inflate(p, b2).map(([u, y]) => new Vector2(u, y))));
  let cab = across(house, gw, b2, far ? 1 : simple ? 2 : 3, far ? 3 : simple ? 5 : 12, simple ? 1 : Math.round((gw - 2 * b2) / 0.05));
  if (!simple) {
    // Open the frame: no floor, no screens, no window tunnels; the outer 5 cm of each stays as pillars.
    const grown = holes.map((p) => inflate(p, b2 + 0.03));
    cab = keepWhere(cab, (x, y, z, nx, ny, nz) => {
      if (Math.abs(nx) > 0.85 || Math.abs(x) > gw / 2 - b2 - 0.055) return true;
      if (ny < -0.5) return false;
      if (grown.some((p) => inside(p, z, y))) return false;
      if (Math.abs(nz) > 0.25 && y < sp.roofY - 0.01) return false;
      return true;
    });
  }
  paint.add(toCreasedNormals(shapeBody(cab, h, sp.ends, taper), 0.7), 0, 0, 0, tone.getHex());
  const pane = (outline: [number, number][], side: number, into: Parts): void => {
    const g = new ShapeGeometry(new Shape(outline.map(([u, y]) => new Vector2(u, y))));
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i);
      const y = p.getY(i);
      p.setXYZ(i, side * (halfAt(y, u) + (simple ? 0.004 : 0.012)), y, u);
    }
    if (side > 0) g.index!.array.reverse();
    g.deleteAttribute('normal');
    g.computeVertexNormals();
    into.add(g);
  };
  const glassFor = (outline: [number, number][]): [number, number][] => (simple ? outline : inflate(outline, b2 * 0.6));
  if (sp.rearWindow) for (const side of [-1, 1]) pane(glassFor(rear), side, glass);
  if (simple) for (const side of [-1, 1]) pane(front, side, glass);
  const screen = (a: [number, number], c: [number, number], e: [number, number], from: number, to: number): void => {
    const pts: number[] = [];
    const n = 10;
    for (let i = 0; i <= n; i++) {
      const t = from + ((to - from) * i) / n;
      const y = (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t * t * e[1];
      const z = (1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t * t * e[0];
      const dy = 2 * (1 - t) * (c[1] - a[1]) + 2 * t * (e[1] - c[1]);
      const dz = 2 * (1 - t) * (c[0] - a[0]) + 2 * t * (e[0] - c[0]);
      const l = Math.hypot(dy, dz);
      // Out of the glasshouse by its bevel, and a little more.
      const k = b2 + 0.006;
      const ny = (-dz / l) * k;
      const nz = (dy / l) * k;
      const half = halfAt(y, z) - (simple ? 0.06 : 0.035);
      pts.push(-half, y + ny, z + nz, half, y + ny, z + nz);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pts, 3));
    const idx: number[] = [];
    for (let i = 0; i < n; i++) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    g.setIndex(idx);
    g.computeVertexNormals();
    glass.add(g);
  };
  screen(base, screenCtl, roofFront, 0.03, simple ? 0.95 : 0.99);
  screen(roofRear, rearCtl, sp.rearTop, simple ? 0.1 : 0.02, simple ? 0.88 : 0.97);

  // Probe the finished nose and tail so lamps, plates and grille sit on the paint.
  const probe = new Mesh(shell);
  const caster = new Raycaster();
  const skin = (x: number, y: number, dir: 1 | -1): { z: number; tilt: number; n: Vector3 } => {
    caster.set(v1.set(x, y, dir * (h + 1)), v2.set(0, 0, -dir));
    const hit = caster.intersectObject(probe)[0];
    if (!hit?.face) return { z: dir * h, tilt: 0, n: new Vector3(0, 0, dir) };
    const n = hit.face.normal.clone();
    if (n.z * dir < 0) n.negate();
    n.x = 0;
    n.normalize();
    return { z: hit.point.z, tilt: dir > 0 ? -Math.atan2(n.y, n.z) : Math.atan2(n.y, -n.z), n };
  };
  const onSkin = (parts: Parts, w: number, ht: number, d: number, x: number, y: number, dir: 1 | -1, out: number, colour = 0xffffff, bevel = 0.01): void => {
    const s = skin(x, y, dir);
    const c = s.n.clone().multiplyScalar(out - d / 2);
    parts.add(round > 0 ? new RoundedBoxGeometry(w, ht, d, round, Math.min(bevel, w / 2.01, ht / 2.01, d / 2.01)) : new BoxGeometry(w, ht, d), x, y + c.y, s.z + c.z, colour, s.tilt);
  };
  const disc = (parts: Parts, r: number, d: number, x: number, y: number, dir: 1 | -1, out: number, colour = 0xffffff): void => {
    const s = skin(x, y, dir);
    const c = s.n.clone().multiplyScalar(out - d / 2);
    parts.add(new CylinderGeometry(r, r, d, far ? 8 : 24), x, y + c.y, s.z + c.z, colour, Math.PI / 2 + s.tilt);
  };

  // Mirrors, handles, rubbing strips and arches.
  for (const x of [-1, 1]) {
    paint.box(0.14, 0.09, 0.07, x * (width / 2 + 0.05), beltAt(cowl) + 0.08, cowl - 0.12, tone.getHex(), 0.03);
    trim.box(0.05, 0.05, 0.1, x * (width / 2 + 0.005), beltAt(cowl) + 0.06, cowl - 0.1, 0x111214, 0.02);
    if (far) continue;
    trim.box(0.03, 0.07, len - 2.4, x * (width / 2 - 0.004), 0.4 + raised, (axles[0] + axles[1]) / 2, worn ? 0x1a1b1c : 0x0c0d0e, 0.012);
    if (kind === 'old') chrome.box(0.012, 0.014, len - 1.0, x * (width / 2 + 0.002), beltAt(0) - 0.05, 0, 0xffffff, 0.005);
    for (const z of axles) {
      trim.add(new TorusGeometry(arch + 0.012, 0.026, 6, 18, Math.PI), x * (width / 2 - 0.05), radius, z, 0x0b0b0c, 0, Math.PI / 2, 0);
      trim.add(well(arch - 0.01, width - 0.3), 0, radius, z, 0x050506, 0, 0, Math.PI / 2);
    }
    if (simple) {
      // Shut lines and handles drawn on; the detailed car has real doors.
      for (const z of [doorFront, sp.pillarB]) trim.box(0.006, beltAt(z) - 0.38 - raised, 0.012, x * (width / 2 - 0.004), (beltAt(z) + 0.38 + raised) / 2, z, 0x060607, 0.002);
      if (kind !== 'van') trim.box(0.006, beltAt(cabinRear) - 0.4 - raised, 0.012, x * (width / 2 - 0.004), (beltAt(cabinRear) + 0.4 + raised) / 2, cabinRear, 0x060607, 0.002);
      for (const z of [sp.pillarB + 0.12, cabinRear + 0.14]) trim.box(0.02, 0.025, 0.12, x * (width / 2 - 0.004), beltAt(z) - 0.08, z, 0x8a8f94, 0.008);
    }
  }
  trim.box(width - 0.3, 0.04, len - 0.7, 0, sill + 0.02, 0, 0x08090a, 0);
  // Far off, the dark of the wheel arches stands in for the wells.
  if (far) for (const z of axles) trim.box(width - 0.14, arch * 0.75, arch * 1.5, 0, radius + arch * 0.5, z, 0x050506, 0);
  // Grille, bumpers, lamps and plates.
  const plateIndex = o.plate ?? seed % PLATES;
  const plateF = (sp.chrome ? 0.52 : 0.45) + raised;
  const plateR = (sp.chrome ? 0.56 : 0.57) + raised;
  const plateAt = (y: number, dir: 1 | -1): void => onSkin(trim, 0.53, 0.13, 0.02, 0, y, dir, 0.014, 0x111111, 0.006);
  if (sp.chrome) {
    onSkin(chrome, width - 0.16, 0.07, 0.08, 0, 0.4 + raised, 1, 0.05, 0xffffff, 0.03);
    onSkin(chrome, width - 0.16, 0.07, 0.08, 0, 0.42 + raised, -1, 0.05, 0xffffff, 0.03);
    // A simple slatted grille between round lamps.
    onSkin(trim, width - 0.62, 0.16, 0.04, 0, sp.noseY - 0.1, 1, 0.012, 0x16181a, 0.015);
    if (!far) for (let k = 0; k < 4; k++) onSkin(chrome, width - 0.66, 0.012, 0.02, 0, sp.noseY - 0.155 + k * 0.035, 1, 0.022, 0xffffff, 0.004);
  } else {
    onSkin(trim, 0.78, 0.13, 0.05, 0, 0.6 + raised, 1, 0.012, 0x0b0c0d, 0.02);
    if (!far) for (let k = 0; k < 3; k++) onSkin(trim, 0.7, 0.012, 0.03, 0, 0.565 + raised + k * 0.035, 1, 0.022, 0x2a2c2f, 0.004);
    onSkin(trim, 1.1, 0.12, 0.06, 0, 0.36 + raised, 1, 0.012, 0x0a0a0b, 0.03);
    onSkin(trim, width - 0.3, 0.13, 0.06, 0, 0.4 + raised, -1, 0.02, 0x0b0b0c, 0.03);
  }
  if (!far && o.plate !== null) {
    plateAt(plateF, 1);
    plateAt(plateR, -1);
  }
  const lampY = sp.round ? sp.noseY - 0.08 : Math.min(0.67 + raised, sp.noseY - 0.05);
  for (const x of [-1, 1]) {
    const lx = x * (width / 2 - (sp.round ? 0.22 : 0.31));
    if (sp.round) {
      disc(chrome, 0.095, 0.05, lx, lampY, 1, 0.03);
      disc(lamps, 0.078, 0.03, lx, lampY, 1, 0.045);
    } else {
      onSkin(trim, 0.4, 0.15, 0.05, lx, lampY, 1, 0.012, 0x16181a, 0.03);
      onSkin(lamps, 0.3, 0.075, 0.03, lx, lampY + 0.002, 1, 0.022, 0xffffff, 0.025);
    }
    // Amber indicators beside the lamps, front and back.
    const ix = x * (width / 2 - 0.1);
    if (!far) onSkin(trim, 0.08, 0.05, 0.02, ix, lampY - 0.03, 1, 0.018, 0x8a4a08, 0.01);
    if (!far) onSkin(x > 0 ? blinkL : blinkR, 0.07, 0.042, 0.01, ix, lampY - 0.03, 1, 0.024);
    const ty = sp.deck ? sp.deck - 0.13 : Math.min(0.8 + raised, sp.tailY - 0.13);
    const tx = x * (width / 2 - (sp.chrome ? 0.2 : 0.3));
    if (!far) onSkin(trim, sp.chrome ? 0.2 : 0.36, sp.chrome ? 0.2 : 0.13, 0.05, tx, ty, -1, 0.012, 0x1a0606, 0.025);
    onSkin(tails, sp.chrome ? 0.15 : 0.3, sp.chrome ? 0.09 : 0.09, 0.03, tx, ty + (sp.chrome ? 0.035 : 0), -1, 0.02, 0xffffff, 0.02);
    if (!far) onSkin(x > 0 ? blinkL : blinkR, sp.chrome ? 0.15 : 0.12, 0.04, 0.012, tx, ty - (sp.chrome ? 0.05 : 0.065), -1, 0.025);
  }

  if (sp.bed) {
    // The load bed: three walls and a tailgate standing on the floor the body ends in, a dark
    // ribbed liner, and what such a truck always carries: the spare, lying flat behind the cab.
    const rim = sp.bed.top;
    // The body's outline is drawn a bevel inside its skin.
    const floor = sp.bed.floor + b;
    const wall = 0.05;
    const u0 = bedFront - 0.02;
    const u1 = tail + 0.02;
    const mid = (u0 + u1) / 2;
    const span = u0 - u1;
    const half = (width / 2) * top(rim) - wall / 2 - 0.004;
    const tall = rim - floor + 0.03;
    for (const x of [-1, 1]) {
      paint.box(wall, tall, span, x * half, floor + tall / 2 - 0.03, mid, tone.getHex(), 0.016);
      // The rail ropes are tied to, along the outside of each wall.
      if (!far) trim.add(new CylinderGeometry(0.012, 0.012, span - 0.3, 6).rotateX(Math.PI / 2), x * (half + wall / 2 + 0.016), rim - 0.07, mid, 0x2a2c2e);
      if (!far) for (let k = 0; k < 4; k++) trim.box(0.02, 0.03, 0.03, x * (half + wall / 2 + 0.008), rim - 0.07, u1 + 0.3 + ((span - 0.6) * k) / 3, 0x2a2c2e, 0.006);
    }
    paint.box(half * 2, tall + 0.06, wall, 0, floor + tall / 2, u0 - wall / 2, tone.getHex(), 0.016);
    paint.box(half * 2 - wall, tall, wall, 0, floor + tall / 2 - 0.03, u1 + wall / 2, tone.getHex(), 0.016);
    trim.box(half * 2 - wall, 0.02, span - wall * 2, 0, floor + 0.012, mid, 0x232425, 0);
    if (!far) {
      for (let k = 0; k < 7; k++) trim.box(0.03, 0.012, span - wall * 2 - 0.1, (k - 3) * ((half * 2 - 0.3) / 6), floor + 0.026, mid, 0x2d2f31, 0.004);
      // Latches on the tailgate's corners.
      for (const x of [-1, 1]) trim.box(0.05, 0.07, 0.02, x * (half - 0.12), rim - 0.1, u1 - 0.006, 0x1c1d1f, 0.008);
    }
    // Seen from afar it is a dark ring and no more.
    if (!simple) trim.add(wheelGeometry(radius, sp.tyre ?? 0.2, worn).clone().rotateZ(Math.PI / 2), 0.18, floor + 0.03 + (sp.tyre ?? 0.2) / 2, u0 - wall - radius - 0.06);
    else if (!far) trim.add(new TorusGeometry(radius - 0.1, 0.1, 6, 16).rotateX(Math.PI / 2), 0.18, floor + 0.12, u0 - wall - radius - 0.06, 0x0c0c0d);
  }
  if (sp.band !== undefined) {
    // The band every such bus wears along its side, under the windows; short of the rounded ends.
    for (const x of [-1, 1]) trim.box(0.03, 0.11, len - 1.1, x * ((width / 2) * top(beltAt(0) - 0.13) - 0.003), beltAt(0) - 0.13, -0.05, sp.band, 0.01);
  }
  if (kind === 'microbus' && !far) {
    // The sliding door on the kerb side: its shut lines and the rail it runs along.
    const x = -(width / 2) * top(0.9) + 0.004;
    for (const u of [sp.pillarB - 0.08, sp.pillarB - 1.05]) trim.box(0.006, beltAt(u) - 0.42 - raised, 0.012, x, (beltAt(u) + 0.42 + raised) / 2, u, 0x060607, 0.002);
    trim.box(0.012, 0.02, 1.05, x - 0.004, beltAt(0) - 0.26, sp.pillarB - 1.45, 0x1b1c1e, 0.004);
  }
  if (sp.panes && sp.rearWindow) {
    // Uprights across the long side window: from outside it reads as a row of panes.
    const yb0 = Math.max(beltAt(sp.pillarB) + 0.05, sp.rearTop[1] + 0.06);
    const yt0 = sp.roofY - 0.08;
    const from = sp.pillarB - 0.04;
    const to = sp.roofR + 0.25;
    for (const x of [-1, 1]) for (let k = 1; k < sp.panes; k++) {
      const u = from + ((to - from) * k) / sp.panes;
      const ym = (yb0 + yt0) / 2;
      const lean = Math.atan2(((gw / 2) * (taper(yb0) - taper(yt0))), yt0 - yb0);
      paint.box(0.03, yt0 - yb0 + 0.1, 0.07, x * ((gw / 2) * taper(ym) + 0.012), ym, u, tone.getHex(), 0.008, 0, 0, x * lean);
    }
  }

  // Doors: the detailed car's front doors open on hinges at their front edge.
  const doors: { driver: Group | null; passenger: Group | null } = { driver: null, passenger: null };
  const t = 0.05;
  if (!simple) {
    const gap = 0.006;
    const panel = (u0: number, u1: number): Shape => new Shape([
      new Vector2(u0, floorY - b + gap + 0.02), new Vector2(u1, floorY - b + gap + 0.02), new Vector2(u1, beltAt(u1) + 0.02), new Vector2(u0, beltAt(u0) + 0.02),
    ]);
    const doorGeo = (u0: number, u1: number, side: number): BufferGeometry => {
      const g = new ExtrudeGeometry(panel(u0, u1), { depth: t - 0.024, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 3, curveSegments: 4 });
      g.translate(0, 0, -(t - 0.024) / 2);
      g.rotateY(-Math.PI / 2);
      g.translate(side * (width / 2 - t / 2), 0, 0);
      return toCreasedNormals(shapeBody(g, h, sp.ends, top), 0.7);
    };
    for (const side of [1, -1]) {
      // Rear doors stay shut; they are part of the body.
      paint.add(doorGeo(cabinRear - b + gap, sp.pillarB - gap, side), 0, 0, 0, tone.getHex());
      cabin.box(0.02, beltAt(sp.pillarB) - floorY - 0.02, sp.pillarB - cabinRear - 0.1, side * (width / 2 - t - 0.012), (beltAt(sp.pillarB) + floorY) / 2, (sp.pillarB + cabinRear) / 2, 0x3a3631, 0.008);
      trim.box(0.02, 0.025, 0.12, side * (width / 2 + 0.002), beltAt(sp.pillarB) - 0.08, cabinRear + 0.14, 0x8a8f94, 0.008);
      const hinge = new Group();
      hinge.position.set(side * (width / 2 - t / 2), 0, doorFront + b - gap);
      const dp = new Parts();
      const dg = new Parts();
      const dc = new Parts();
      const dt = new Parts();
      // The passenger door was once replaced, and never quite matched.
      dp.add(doorGeo(sp.pillarB + gap, doorFront + b - gap, side), 0, 0, 0, side < 0 && kind === 'old' ? 0xb9ad8e : tone.getHex());
      pane(glassFor(front), side, dg);
      // Inside: a door card with an armrest and a pull.
      const du = (sp.pillarB + doorFront + b) / 2;
      const dl = doorFront + b - sp.pillarB - 0.08;
      dc.box(0.02, beltAt(du) - floorY, dl, side * (width / 2 - t - 0.012), (beltAt(du) + floorY) / 2 + 0.01, du, worn ? 0x5b4a3a : 0x2e2f31, 0.008);
      dc.box(0.06, 0.04, dl * 0.55, side * (width / 2 - t - 0.045), floorY + 0.25, du - 0.04, worn ? 0x3e3127 : 0x202123, 0.015);
      dt.box(0.02, 0.025, 0.12, side * (width / 2 + 0.002), beltAt(sp.pillarB) - 0.08, sp.pillarB + 0.14, 0x8a8f94, 0.008);
      for (const [parts, mat] of [[dp, worn ? wornM : paintM], [dg, clearGlass], [dc, cabinM], [dt, trimM]] as [Parts, Material][]) {
        // Only the door's paint throws a shadow; the inside is in the roof's shade already.
        const m = parts.mesh(mat, mat === wornM || mat === paintM);
        m.position.sub(hinge.position);
        if (mat === clearGlass) m.renderOrder = 2;
        hinge.add(m);
      }
      inner.add(hinge);
      doors[side > 0 ? 'driver' : 'passenger'] = hinge;
    }
  }

  // Inside, for the car people are seen in.
  const seatX = width / 2 - 0.44;
  const hipU = sp.pillarB + 0.18;
  const seats = { driver: new Vector3(seatX, sp.hipY, hipU), passenger: new Vector3(-seatX, sp.hipY, hipU) };
  const footU = Math.min(hipU + 0.78, doorFront - 0.06);
  const feet = {
    driver: { L: new Vector3(seatX + 0.13, floorY + 0.08, footU), R: new Vector3(seatX - 0.12, floorY + 0.08, footU) },
    passenger: { L: new Vector3(-seatX + 0.12, floorY + 0.08, footU), R: new Vector3(-seatX - 0.13, floorY + 0.08, footU) },
  };
  const column = new Group();
  const wheelTurn = new Group();
  const wheelU = hipU + (sp.hipY > 0.55 ? 0.42 : 0.5);
  const wheelY = sp.hipY + 0.36;
  if (!simple) {
    const seatC = worn ? 0x6a4b33 : 0x2b2b2e;
    const seatD = worn ? 0x4d3624 : 0x1f1f21;
    for (const sx of [seatX, -seatX]) {
      cabin.box(0.5, 0.12, 0.5, sx, sp.hipY - 0.1, hipU + 0.02, seatC, 0.05);
      cabin.box(0.48, 0.62, 0.12, sx, sp.hipY + 0.24, hipU - 0.27, seatC, 0.05, -0.22);
      cabin.box(0.26, 0.17, 0.1, sx, sp.hipY + 0.66, hipU - 0.37, seatD, 0.04, -0.15);
      cabin.box(0.42, sp.hipY - 0.16 - floorY + 0.02, 0.42, sx, (sp.hipY - 0.16 + floorY) / 2, hipU + 0.02, 0x111111, 0.01);
    }
    // Rear bench, floor, a parcel shelf over the boot and the headlining.
    const rearU = cabinRear + 0.36;
    if (kind !== 'van' && !sp.noBench) {
      cabin.box(width - 0.36, 0.13, 0.46, 0, sp.hipY - 0.12, rearU + 0.06, seatC, 0.05);
      cabin.box(width - 0.36, 0.58, 0.12, 0, sp.hipY + 0.2, cabinRear + 0.04, seatC, 0.05, -0.18);
    } else if (sp.bed) {
      // A single cab: the padded wall behind the seats, no higher than the glass begins.
      cabin.box(width - 0.2, beltAt(cabinRear) - floorY, 0.05, 0, (beltAt(cabinRear) + floorY) / 2, cabinRear - 0.04, seatD, 0.01);
    } else cabin.box(width - 0.2, beltAt(cabinRear) - floorY + 0.4, 0.05, 0, (beltAt(cabinRear) + floorY + 0.4) / 2, cabinRear + 0.05, 0x2a2b2d, 0.01);
    if (kind === 'microbus') {
      // Rows of seats to the back: only their backs and headrests show over the waist through the long windows.
      for (const u of [cabinRear - 0.45, cabinRear - 1.05]) {
        for (const x of [-0.42, 0.14, 0.56]) {
          cabin.box(0.4, 0.46, 0.1, x, beltAt(u) + 0.14, u, seatC, 0.04, -0.12);
          cabin.box(0.2, 0.14, 0.08, x, beltAt(u) + 0.47, u - 0.05, seatD, 0.03, -0.1);
        }
      }
    }
    cabin.box(width - 0.14, 0.03, doorFront - cabinRear, 0, floorY + 0.005, (doorFront + cabinRear) / 2, 0x1c1b1a, 0.005);
    cabin.box(width - 0.2, 0.02, sp.roofF - sp.roofR - 0.1, 0, sp.roofY - 0.025, (sp.roofF + sp.roofR) / 2, worn ? 0xb3aa98 : 0x8d8d89, 0.01);
    if (!sp.deck && kind !== 'van' && !sp.bed && kind !== 'microbus') cabin.box(width - 0.24, 0.02, cabinRear - sp.rearTop[0] - 0.12, 0, beltAt(cabinRear) + 0.02, (cabinRear + sp.rearTop[0]) / 2 + 0.04, 0x1a1a1b, 0.006);
    // Dashboard: a long padded shelf with the instruments in front of the driver.
    const dashU = wheelU + 0.16;
    const dashTop = beltAt(dashU) + 0.04;
    cabin.box(width - 0.12, 0.28, cowl - dashU + 0.1, 0, dashTop - 0.14, (cowl + dashU) / 2 - 0.02, worn ? 0x2d2a26 : 0x1d1e20, 0.05);
    cabin.box(0.34, 0.1, 0.16, seatX, dashTop + 0.02, dashU + 0.06, 0x18191b, 0.04);
    cabin.box(0.24, 0.07, 0.01, seatX, dashTop - 0.02, dashU - 0.02, 0x0b1210, 0.004, 0.4);
    cabin.box(0.3, 0.14, 0.02, -seatX, dashTop - 0.12, dashU - 0.01, worn ? 0x24211e : 0x17181a, 0.01);
    cabin.box(0.22, 0.3, 0.3, 0, floorY + 0.15, dashU - 0.08, 0x151516, 0.04);
    cabin.box(0.04, 0.16, 0.04, 0, floorY + 0.36, hipU + 0.32, 0x111111, 0.015, -0.3);
    cabin.add(new CylinderGeometry(0.03, 0.03, 0.03, 12), 0, floorY + 0.45, hipU + 0.36, 0x222222);
    // Rear-view mirror under the top of the screen.
    cabin.box(0.24, 0.07, 0.03, 0, sp.roofY - 0.13, sp.roofF - 0.07, 0x141414, 0.02);
    // Steering column and a thin-rimmed wheel that turns.
    column.position.set(seatX, wheelY, wheelU);
    column.rotation.x = 0.42;
    const rim = new Parts();
    rim.add(new TorusGeometry(0.185, 0.016, 8, 36), 0, 0, 0, 0x151515);
    for (const a of [Math.PI / 2 + 0.25, Math.PI / 2 - 0.25 + Math.PI, -Math.PI / 2]) rim.box(0.16, 0.025, 0.014, Math.cos(a) * 0.09, Math.sin(a) * 0.09, 0.02, 0x1a1a1a, 0.006, 0, 0, a);
    rim.add(new CylinderGeometry(0.05, 0.055, 0.05, 16), 0, 0, 0.03, 0x1d1d1d, Math.PI / 2);
    wheelTurn.add(rim.mesh(cabinM, false));
    column.add(wheelTurn);
    const shaft = new Mesh(new CylinderGeometry(0.03, 0.04, 0.34, 10), cabinM);
    shaft.geometry.setAttribute('color', new Float32BufferAttribute(new Float32Array(shaft.geometry.attributes.position.count * 3).fill(0.06), 3));
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = 0.2;
    column.add(shaft);
    inner.add(column);
    if (sp.rack ?? kind === 'old') {
      // A roof rack, a faded sticker on the back glass and a scuffed bumper corner: years of use.
      for (const x of [-1, 1]) chrome.box(0.03, 0.03, sp.roofF - sp.roofR - 0.25, x * (gw / 2 * taper(sp.roofY) - 0.08), sp.roofY + b2 + 0.05, (sp.roofF + sp.roofR) / 2, 0xffffff, 0.01);
      for (const z of [sp.roofF - 0.2, sp.roofR + 0.2]) chrome.box(gw * taper(sp.roofY) - 0.1, 0.02, 0.03, 0, sp.roofY + b2 + 0.07, z, 0xffffff, 0.008);
      for (const x of [-1, 1]) for (const z of [sp.roofF - 0.2, sp.roofR + 0.2]) trim.box(0.04, 0.07, 0.05, x * (gw / 2 * taper(sp.roofY) - 0.08), sp.roofY + b2 + 0.02, z, 0x111111, 0.01);
    }
  }

  // Wheels on their own pivots: steer about Y, roll about X.
  const steerers: Group[] = [];
  const spinners: Mesh[] = [];
  const wheelGeo = wheelGeometry(radius, sp.tyre ?? 0.2, worn);
  const track = width - 0.32;
  for (const z of axles) for (const x of [-1, 1]) {
    // Far off the wheels are part of the body: nobody sees them turn from there.
    if (far) { trim.add(wheelGeo, x * (track / 2), radius, z); continue; }
    const pivot = new Group();
    pivot.position.set(x * (track / 2), radius, z);
    const w = new Mesh(wheelGeo, wheelM);
    w.castShadow = true;
    pivot.add(w);
    object.add(pivot);
    spinners.push(w);
    if (z > 0) steerers.push(pivot);
  }
  const contact = new Mesh(new PlaneGeometry(width + 0.5, len + 0.5).rotateX(-Math.PI / 2), contactM);
  contact.position.y = 0.012;
  contact.renderOrder = -1;
  object.add(contact);
  const beam = new Mesh(beamG, beamM);
  beam.position.set(0, 0.03, h - 0.2);
  beam.visible = false;
  object.add(beam);

  const headM = headOff.clone();
  const tailM = tailOff.clone();
  if (far) {
    // One draw for paint and trim together, one shadow.
    paint.add(trim.geometry());
    inner.add(paint.mesh(paintM, true), lamps.mesh(headM), tails.mesh(tailM));
  } else inner.add(paint.mesh(worn ? wornM : paintM, true), trim.mesh(trimM), lamps.mesh(headM), tails.mesh(tailM), ...(o.plate === null ? [] : [o.plates === 'egypt' ? egyptPlates(plateIndex, skin, plateF, plateR) : new Mesh(plateUv(plateIndex, skin, plateF, plateR), plates())]));
  const glassMesh = glass.mesh(simple ? darkGlass : clearGlass);
  if (!simple) glassMesh.renderOrder = 2;
  inner.add(glassMesh);
  if (!chrome.empty) inner.add(chrome.mesh(chromeM, true));
  if (!cabin.empty) inner.add(cabin.mesh(cabinM, false));
  const blinkers = far ? [] : [blinkL.mesh(blinkM), blinkR.mesh(blinkM)];
  for (const m of blinkers) { m.visible = false; inner.add(m); }

  let lit = false;
  let braking = false;
  const tailGlow = (): void => {
    tailM.emissiveIntensity = braking ? 7 : lit ? 2.4 : 0.25;
    tailM.color.setHex(braking || lit ? 0x2a0000 : 0x5a0805);
  };
  const palm = new Matrix4();
  const hx = new Vector3();
  const hy = new Vector3();
  const hz = new Vector3();
  const du = (sp.pillarB + doorFront + b) / 2;
  const gp = new Vector3();
  const along = new Vector3();
  const toward = new Vector3();
  const qw = new Quaternion();
  const cross = new Vector3();
  return {
    object, body, kind, length: len, width, wheelBase: axles[1] - axles[0], track, radius, seats, feet,
    roll(distance, steer) {
      for (const w of spinners) w.rotation.x += distance / radius;
      for (const p of steerers) p.rotation.y = -steer;
      wheelTurn.rotation.z = clamp(steer * 5.5, -2.6, 2.6);
    },
    lights(on) {
      lit = on;
      headM.emissiveIntensity = on ? 9 : 0.05;
      headM.color.setHex(on ? 0x000000 : 0xd8dde2);
      beam.visible = on;
      tailGlow();
    },
    brake(on) {
      if (on === braking) return;
      braking = on;
      tailGlow();
    },
    indicate(left, right) {
      if (!blinkers.length) return;
      blinkers[0].visible = left;
      blinkers[1].visible = right;
    },
    door(side, amount) {
      const d = doors[side];
      if (d) d.rotation.y = (side === 'driver' ? -1 : 1) * clamp(amount, 0, 1) * 1.15;
    },
    lean(roll, pitch, lift) {
      body.rotation.set(-pitch, 0, roll);
      body.position.y = 0.4 + lift;
    },
    get wheelTurn() { return wheelTurn.rotation.z; },
    handle(side, inside, out) {
      const d = doors[side];
      const s = side === 'driver' ? 1 : -1;
      if (!d) return out.identity();
      d.updateWorldMatrix(true, false);
      // Outside: palm against the handle, fingers forward round it. Inside: on the pull above the armrest.
      if (inside) gp.set(s * (width / 2 - t - 0.1), floorY + 0.29, du - 0.02);
      else gp.set(s * (width / 2 + 0.035), beltAt(sp.pillarB) - 0.09, sp.pillarB + 0.14);
      gp.sub(d.position);
      hz.set(inside ? s : -s, 0, 0);
      hy.set(0, -0.35, 1).normalize();
      hx.crossVectors(hy, hz);
      return out.makeBasis(hx, hy, hz).setPosition(gp).premultiply(d.matrixWorld);
    },
    rim(a, lift, out) {
      column.updateWorldMatrix(true, false);
      gp.set(Math.cos(a) * 0.185, Math.sin(a) * 0.185, -0.03 - lift).applyMatrix4(column.matrixWorld);
      column.getWorldQuaternion(qw);
      toward.set(-Math.cos(a), -Math.sin(a), 0).applyQuaternion(qw);
      along.set(0, 0, 1).applyQuaternion(qw).multiplyScalar(0.55).addScaledVector(toward, 0.3).normalize();
      // Palm faces the rim from outside, fingers wrap forward round it.
      const y = along.addScaledVector(toward, -along.dot(toward)).normalize();
      palm.makeBasis(cross.crossVectors(y, toward), y, toward).setPosition(gp.addScaledVector(toward, -0.03));
      return out.copy(palm);
    },
    toWorld(local, out) {
      inner.updateWorldMatrix(true, false);
      return out.copy(local).applyMatrix4(inner.matrixWorld);
    },
  };
}

/**
 * A tuk-tuk, 2.7 m by 1.3 m: built from the same parts and shared materials as the cars, so a
 * ring of them costs what a few cars do. The handlebar stands in for the steering wheel (`rim`
 * gives a grip on either side of it), the doorways have no doors (`handle` is the screen's
 * pillar, to hold getting in) and the driver sits on the middle line.
 */
function tuktukModel(color: number, seed: number, simple: boolean, farOff: boolean): CarModel {
  const far = simple && farOff;
  round = far ? 0 : simple ? 1 : 2;
  const rnd = seeded(seed * 31 + 7);
  const len = 2.7;
  const width = 1.3;
  const radius = 0.22;
  const front = 1.0;
  const rearAxle = -0.85;
  const track = 1.2;
  const paint = new Parts();
  const trim = new Parts();
  const chrome = new Parts();
  const cabin = new Parts();
  const glass = new Parts();
  const lamps = new Parts();
  const tails = new Parts();
  const blinkL = new Parts();
  const blinkR = new Parts();
  const body = new Group();
  const inner = new Group();
  body.position.y = 0.4;
  inner.position.y = -0.4;
  body.add(inner);
  const object = new Group();
  object.name = 'car tuktuk';
  object.userData.car = true;
  object.add(body);
  // An auto-rickshaw as Bajaj builds them: a rounded nose over the front wheel with one lamp in
  // it, a raked screen in its frame, a tub behind with the bench in it, and a canvas hood that
  // runs from the screen's header back over the bench and down to the tub, closed at the rear
  // quarters and open at the doorways. Paint a little lighter on the nose, as sun-faded steel
  // is; a band of another colour round the waist.
  const tone = new Color(color);
  const pale = tone.clone().lerp(new Color(0xffffff), 0.12).getHex();
  const band = [0xe8e2d0, 0x1a1a1a, 0xd9a23a][Math.floor(rnd() * 3)];
  const canvas = 0x1f2326;
  const RAKE = -0.23;
  // Floor pan, the sills, the tub's sides with their waist band, the back panel.
  paint.box(1.16, 0.08, 1.86, 0, 0.42, -0.07, color, 0.03);
  for (const x of [-1, 1]) {
    paint.box(0.05, 0.56, 1.1, x * 0.62, 0.72, -0.78, color, 0.02);
    trim.box(0.058, 0.07, 1.1, x * 0.622, 0.93, -0.78, band, 0.01);
    // A mudguard over each rear wheel, which stands outside the tub.
    paint.box(0.19, 0.05, 0.6, x * 0.63, radius * 2 + 0.07, rearAxle, color, 0.02);
    if (!far) for (const dz of [-1, 1]) paint.box(0.19, 0.16, 0.05, x * 0.63, radius * 2 + 0.01, rearAxle + dz * 0.3, color, 0.02, dz * 0.5);
  }
  paint.box(1.28, 0.6, 0.07, 0, 0.72, -1.32, color, 0.04, -0.06);
  // The front: a broad apron leaning back from the mudguard to the dash, a boss in the middle of it for the
  // lamp, and the mudguard itself a shell over the wheel, on its fork.
  paint.box(1.12, 0.66, 0.08, 0, 0.84, 0.86, pale, 0.06, -0.3);
  paint.add(new SphereGeometry(0.5, far ? 8 : 16, far ? 4 : 10).scale(0.52, 0.4, 0.34), 0, 0.84, 0.93, pale);
  paint.add(new SphereGeometry(0.5, far ? 8 : 16, far ? 3 : 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.36, 0.62, 0.68), 0, radius - 0.02, front, color);
  if (!far) for (const x of [-1, 1]) trim.add(new CylinderGeometry(0.018, 0.018, 0.42, 8), x * 0.1, 0.42, front - 0.05, 0x17191b, 0.25);
  // The screen in its frame, raked back to the hood's header.
  glass.box(1.04, 0.6, 0.02, 0, 1.45, 0.665, 0xffffff, 0, RAKE);
  for (const x of [-1, 1]) paint.box(0.05, 0.66, 0.05, x * 0.56, 1.45, 0.665, color, 0.012, RAKE);
  paint.box(1.17, 0.05, 0.05, 0, 1.76, 0.595, color, 0.012);
  // The hood: flat over the seats, a brow over the screen, sloping down behind the bench to a curtain with a window in it.
  trim.box(1.3, 0.05, 1.28, 0, 1.8, -0.04, canvas, 0.025);
  trim.box(1.3, 0.045, 0.16, 0, 1.787, 0.66, canvas, 0.02, 0.18);
  trim.box(1.3, 0.05, 0.54, 0, 1.682, -0.9, canvas, 0.025, -0.48);
  trim.box(1.28, 0.62, 0.04, 0, 1.27, -1.235, canvas, 0.02, 0.33);
  for (const x of [-1, 1]) {
    trim.box(0.03, 0.54, 0.52, x * 0.635, 1.27, -1.02, canvas, 0.012);
    trim.box(0.03, 0.3, 0.5, x * 0.635, 1.56, -0.93, canvas, 0.012, -0.48);
    // The bow that carries it, from the tub up behind the doorway.
    chrome.box(0.03, 0.8, 0.03, x * 0.625, 1.38, -0.26, 0xffffff, 0.01);
    chrome.box(0.03, 0.03, 1.2, x * 0.625, 1.765, 0.0, 0xffffff, 0.01);
  }
  trim.box(1.32, 0.07, 0.02, 0, 1.745, 0.735, band, 0.004);
  if (!far) {
    for (let i = 0; i < 17; i++) trim.box(0.025, 0.08, 0.008, -0.64 + i * 0.08, 1.675, 0.74, i % 2 ? 0xd9a23a : 0xc8321e, 0);
    // The rear window, a strip of clear plastic sewn into the curtain.
    glass.box(0.62, 0.2, 0.012, 0, 1.36, -1.235, 0xffffff, 0, 0.33);
    // Louvres over the engine, the bumper bars, a mudflap behind each rear wheel, the mirrors on their stalks.
    for (let i = 0; i < 4; i++) trim.box(0.46, 0.018, 0.012, 0, 0.6 + i * 0.05, -1.358, 0x121212, 0, -0.06);
    chrome.add(new CylinderGeometry(0.02, 0.02, 1.22, 8), 0, 0.44, -1.4, 0xffffff, 0, 0, Math.PI / 2);
    for (const x of [-1, 1]) {
      trim.box(0.24, 0.24, 0.01, x * (track / 2), 0.2, rearAxle - 0.34, 0x111111, 0);
      chrome.box(0.1, 0.018, 0.018, x * 0.63, 1.32, 0.72, 0xffffff, 0.005);
      trim.box(0.02, 0.11, 0.075, x * 0.69, 1.33, 0.72, 0x15181a, 0.008);
    }
    // One wiper, and the rail the passengers hold, on its two posts behind the driver.
    trim.box(0.36, 0.012, 0.012, 0.12, 1.25, 0.728, 0x0e0e0e, 0, RAKE, 0, 0.5);
    chrome.add(new CylinderGeometry(0.016, 0.016, 1.2, 8), 0, 1.08, 0.04, 0xffffff, 0, 0, Math.PI / 2);
    for (const x of [-1, 1]) chrome.box(0.03, 0.64, 0.03, x * 0.58, 0.77, 0.04, 0xffffff, 0.01);
  }
  // The headlamp in its ring in the nose, tail lamps in the back panel, blinkers on the nose's shoulders.
  lamps.add(new CylinderGeometry(0.085, 0.085, 0.05, 16), 0, 0.84, 1.085, 0xffffff, Math.PI / 2);
  if (!far) chrome.add(new CylinderGeometry(0.105, 0.105, 0.04, 16), 0, 0.84, 1.07, 0xffffff, Math.PI / 2);
  for (const x of [-1, 1]) tails.box(0.09, 0.12, 0.03, x * 0.5, 0.68, -1.362, 0xffffff, 0.01);
  blinkL.box(0.07, 0.05, 0.04, 0.42, 0.98, 0.86, 0xffffff, 0.01, -0.3);
  blinkR.box(0.07, 0.05, 0.04, -0.42, 0.98, 0.86, 0xffffff, 0.01, -0.3);
  // The driver's seat on the middle line, with its low back; the bench for two behind.
  const seats = { driver: new Vector3(0, 0.9, 0.34), passenger: new Vector3(-0.28, 0.86, -0.78) };
  const feet = {
    driver: { L: new Vector3(0.13, 0.52, 0.86), R: new Vector3(-0.13, 0.52, 0.86) },
    passenger: { L: new Vector3(-0.16, 0.52, -0.3), R: new Vector3(-0.4, 0.52, -0.3) },
  };
  cabin.box(0.5, 0.12, 0.36, 0, 0.8, 0.36, 0x3b2a20, 0.04);
  cabin.box(0.5, 0.3, 0.06, 0, 1.0, 0.13, 0x3b2a20, 0.03, -0.1);
  cabin.box(0.44, 0.3, 0.3, 0, 0.62, 0.36, 0x1a1a1a, 0.01);
  cabin.box(1.12, 0.12, 0.44, 0, 0.76, -0.78, 0x6a2a22, 0.04);
  cabin.box(1.12, 0.46, 0.08, 0, 1.06, -1.04, 0x6a2a22, 0.04, -0.15);
  // The handlebar, on a column through the cowl that turns with the front wheel.
  const column = new Group();
  column.position.set(0, 1.08, 0.78);
  const bar = new Parts();
  bar.add(new CylinderGeometry(0.014, 0.014, 0.66, 8), 0, 0, 0, 0xc0c4c8, 0, 0, Math.PI / 2);
  for (const x of [-1, 1]) bar.add(new CylinderGeometry(0.019, 0.019, 0.12, 10), x * 0.29, 0, 0, 0x141414, 0, 0, Math.PI / 2);
  bar.add(new CylinderGeometry(0.02, 0.026, 0.36, 8), 0, -0.17, 0.08, 0x1a1a1a, 0.4);
  const wheelTurn = new Group();
  wheelTurn.add(bar.mesh(cabinM, !simple));
  column.add(wheelTurn);
  inner.add(column);

  // One steered wheel in front, two driven behind.
  const steerers: Group[] = [];
  const spinners: Mesh[] = [];
  const wheelGeo = wheelGeometry(radius, 0.13, true);
  for (const [x, z] of [[0, front], [-track / 2, rearAxle], [track / 2, rearAxle]]) {
    if (far) { trim.add(wheelGeo, x, radius, z); continue; }
    const pivot = new Group();
    pivot.position.set(x, radius, z);
    const w = new Mesh(wheelGeo, wheelM);
    w.castShadow = true;
    pivot.add(w);
    object.add(pivot);
    spinners.push(w);
    if (z > 0) steerers.push(pivot);
  }
  const contact = new Mesh(new PlaneGeometry(width + 0.4, len + 0.4).rotateX(-Math.PI / 2), contactM);
  contact.position.y = 0.012;
  contact.renderOrder = -1;
  object.add(contact);
  const beam = new Mesh(beamG, beamM);
  beam.position.set(0, 0.03, len / 2 - 0.1);
  beam.scale.setScalar(0.7);
  beam.visible = false;
  object.add(beam);
  const headM = headOff.clone();
  const tailM = tailOff.clone();
  if (far) {
    paint.add(trim.geometry());
    inner.add(paint.mesh(paintM, true), lamps.mesh(headM), tails.mesh(tailM));
  } else inner.add(paint.mesh(wornM, true), trim.mesh(trimM, true), lamps.mesh(headM), tails.mesh(tailM), chrome.mesh(chromeM, true), cabin.mesh(cabinM, !simple));
  if (!far) {
    const g = glass.mesh(clearGlass);
    g.renderOrder = 2;
    inner.add(g);
  }
  const blinkers = far ? [] : [blinkL.mesh(blinkM), blinkR.mesh(blinkM)];
  for (const m of blinkers) { m.visible = false; inner.add(m); }
  let lit = false;
  let braking = false;
  const tailGlow = (): void => {
    tailM.emissiveIntensity = braking ? 7 : lit ? 2.4 : 0.25;
    tailM.color.setHex(braking || lit ? 0x2a0000 : 0x5a0805);
  };
  const gp = new Vector3();
  const hx = new Vector3();
  const hy = new Vector3();
  const hz = new Vector3();
  return {
    object, body, kind: 'tuktuk', length: len, width, wheelBase: front - rearAxle, track, radius, seats, feet,
    roll(distance, steer) {
      for (const w of spinners) w.rotation.x += distance / radius;
      for (const p of steerers) p.rotation.y = -steer;
      // A handlebar turns with its wheel, not five times over as a steering wheel does.
      wheelTurn.rotation.y = -clamp(steer, -0.6, 0.6);
    },
    lights(on) {
      lit = on;
      headM.emissiveIntensity = on ? 9 : 0.05;
      headM.color.setHex(on ? 0x000000 : 0xd8dde2);
      beam.visible = on;
      tailGlow();
    },
    brake(on) {
      if (on === braking) return;
      braking = on;
      tailGlow();
    },
    indicate(left, right) {
      if (!blinkers.length) return;
      blinkers[0].visible = left;
      blinkers[1].visible = right;
    },
    door() { /* doorways, no doors */ },
    lean(roll, pitch, lift) {
      body.rotation.set(-pitch, 0, roll);
      body.position.y = 0.4 + lift;
    },
    get wheelTurn() { return -wheelTurn.rotation.y * 5.5; },
    handle(side, _inside, out) {
      // The screen's pillar on that side, at shoulder height: held getting in and out.
      const s = side === 'driver' ? 1 : -1;
      inner.updateWorldMatrix(true, false);
      gp.set(s * 0.58, 1.3, 0.69);
      hz.set(-s, 0, 0);
      hy.set(0, 1, 0);
      hx.crossVectors(hy, hz);
      return out.makeBasis(hx, hy, hz).setPosition(gp).premultiply(inner.matrixWorld);
    },
    rim(a, lift, out) {
      // Angles toward the driver's left take the left grip, the rest the right one.
      column.updateWorldMatrix(true, false);
      const s = Math.cos(a) >= 0 ? 1 : -1;
      gp.set(s * 0.29, 0.02 + 0.03 + lift, 0);
      wheelTurn.updateWorldMatrix(true, false);
      gp.applyMatrix4(wheelTurn.matrixWorld);
      // Palm down on the grip, fingers forward over it.
      hz.set(0, -1, 0).transformDirection(wheelTurn.matrixWorld);
      hy.set(0, 0.2, 1).normalize().transformDirection(wheelTurn.matrixWorld);
      hy.addScaledVector(hz, -hy.dot(hz)).normalize();
      hx.crossVectors(hy, hz);
      return out.makeBasis(hx, hy, hz).setPosition(gp);
    },
    toWorld(local, out) {
      inner.updateWorldMatrix(true, false);
      return out.copy(local).applyMatrix4(inner.matrixWorld);
    },
  };
}

/** Front and rear plates with their uv, laid on the paint. */
function plateUv(index: number, skin: (x: number, y: number, dir: 1 | -1) => { z: number; tilt: number; n: Vector3 }, yf: number, yr: number, make: () => BufferGeometry = () => plateGeometry(index)): BufferGeometry {
  const list: BufferGeometry[] = [];
  for (const [y, dir] of [[yf, 1], [yr, -1]] as [number, 1 | -1][]) {
    const s = skin(0, y, dir);
    const g = make();
    if (dir < 0) g.rotateY(Math.PI);
    g.rotateX(s.tilt);
    g.translate(0, y + s.n.y * 0.0255, s.z + s.n.z * 0.0255);
    list.push(g);
  }
  return mergeGeometries(list)!;
}

/** Colours cars come in: mostly quiet, a few brighter. */
export const CAR_COLOURS = [0x9aa3ab, 0x2c3e55, 0x7a1f22, 0xe8e6df, 0x2b2d30, 0x4f6b5a, 0xb8873a, 0x5d6f86, 0x8c8f91, 0x1e4a5e, 0xc9c2b2, 0x6b2f4a];

/** Eastern Arabic digits, and letters seen on Egyptian plates. */
const EG_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const EG_LETTERS = 'أبجدرسصطعفقلمنهوى';

/**
 * Egyptian private plates (the pattern since 2008): white, a pale blue band along the top with
 * EGYPT on the left and مصر on the right, then the letters on the right and the numbers on the
 * left of a thin upright line. One small canvas per car, so nothing is shared to keep alive.
 */
function egyptPlates(index: number, skin: (x: number, y: number, dir: 1 | -1) => { z: number; tilt: number; n: Vector3 }, yf: number, yr: number): Mesh {
  const W = 0.4;
  const H = 0.12;
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 96;
  const c = canvas.getContext('2d')!;
  const r = seeded(7100 + index * 13);
  c.fillStyle = '#f1f1ec';
  c.fillRect(0, 0, 320, 96);
  c.fillStyle = '#5aa6dc';
  c.fillRect(0, 0, 320, 28);
  c.fillStyle = '#141414';
  c.textBaseline = 'middle';
  c.font = 'bold 20px Arial, sans-serif';
  c.textAlign = 'left';
  c.fillText('EGYPT', 12, 15);
  c.textAlign = 'right';
  c.font = 'bold 22px "Geeza Pro", "Noto Naskh Arabic", "Arial", sans-serif';
  c.fillText('مصر', 308, 15);
  const n = 3 + Math.floor(r() * 2);
  let digits = '';
  for (let i = 0; i < n; i++) digits += EG_DIGITS[i === 0 ? 1 + Math.floor(r() * 9) : Math.floor(r() * 10)];
  let letters = '';
  for (let i = 0; i < 3; i++) letters += (i ? ' ' : '') + EG_LETTERS[Math.floor(r() * EG_LETTERS.length)];
  c.font = 'bold 46px "Geeza Pro", "Noto Naskh Arabic", "Arial", sans-serif';
  c.textAlign = 'center';
  c.fillText(letters, 240, 64);
  c.fillText(digits.split('').join(' '), 80, 64);
  c.fillRect(158, 34, 3, 56);
  c.strokeStyle = '#1a1a1a';
  c.lineWidth = 3;
  c.strokeRect(1.5, 1.5, 317, 93);
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  const m = new MeshStandardMaterial({ map: t, roughness: 0.4, metalness: 0.1, envMapIntensity: 0.8 });
  m.name = 'egyptian plate';
  return new Mesh(plateUv(index, skin, yf, yr, () => new PlaneGeometry(W, H)), m);
}
