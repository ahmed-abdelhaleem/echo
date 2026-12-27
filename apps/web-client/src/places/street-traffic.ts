import {
  AdditiveBlending, BoxGeometry, BufferGeometry, Color, CylinderGeometry, Euler, ExtrudeGeometry, Float32BufferAttribute, Group, LatheGeometry, Matrix4, Mesh,
  MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, Raycaster, ShaderMaterial, Shape, ShapeGeometry, TorusGeometry, Vector2, Vector3,
  type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, damp } from '../character/clips';
import type { Blocker, CollisionWorld } from '../world/collision';
import { BODY_RADIUS } from '../play/walker';
import { at, plain, slab } from '../world/kit';
import { painted, seeded } from '../world/models';
import { L } from './street-set';
import { SIGN } from './street-props';

/** A sampled lane: points every metre or so, with the speed the curve allows. */
interface Route { p: Vector3[]; s: number[]; limit: number[]; length: number; stopAt: number }

const v1 = new Vector3();
const v2 = new Vector3();

function route(parts: (Vector3 | { centre: Vector3; from: number; to: number; r: number })[], stopX: number, axis: 'x' | 'z' = 'x'): Route {
  const pts: Vector3[] = [];
  for (const part of parts) {
    if (part instanceof Vector3) { pts.push(part.clone()); continue; }
    const n = 14;
    for (let i = 0; i <= n; i++) {
      const a = part.from + ((part.to - part.from) * i) / n;
      pts.push(new Vector3(part.centre.x + Math.cos(a) * part.r, 0, part.centre.z + Math.sin(a) * part.r));
    }
  }
  // Resample evenly so speed and lookahead are simple.
  const dense: Vector3[] = [pts[0].clone()];
  for (let i = 1; i < pts.length; i++) {
    const d = pts[i].distanceTo(pts[i - 1]);
    const n = Math.max(1, Math.ceil(d / 0.5));
    for (let k = 1; k <= n; k++) dense.push(pts[i - 1].clone().lerp(pts[i], k / n));
  }
  const s = [0];
  for (let i = 1; i < dense.length; i++) s.push(s[i - 1] + dense[i].distanceTo(dense[i - 1]));
  const limit: number[] = dense.map((_, i) => {
    const a = dense[Math.max(0, i - 3)];
    const b = dense[i];
    const c = dense[Math.min(dense.length - 1, i + 3)];
    const turn = Math.abs(Math.atan2(c.x - b.x, c.z - b.z) - Math.atan2(b.x - a.x, b.z - a.z));
    const bend = Math.min(turn, Math.PI * 2 - turn);
    return bend > 0.12 ? 4.2 : 8.5;
  });
  // Smooth the limits backward so cars brake before bends.
  for (let i = limit.length - 2; i >= 0; i--) limit[i] = Math.min(limit[i], Math.sqrt(limit[i + 1] ** 2 + 2 * 2.5 * (s[i + 1] - s[i])));
  let stopAt = Infinity;
  for (let i = 1; i < dense.length; i++) {
    const a = dense[i - 1][axis] - stopX;
    const b = dense[i][axis] - stopX;
    if (Math.sign(a) !== Math.sign(b)) { stopAt = s[i]; break; }
  }
  return { p: dense, s, limit, length: s[s.length - 1], stopAt };
}

function sample(r: Route, at: number, out: Vector3): number {
  const s = clamp(at, 0, r.length);
  let lo = 0;
  let hi = r.s.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (r.s[m] <= s) lo = m; else hi = m; }
  const k = (s - r.s[lo]) / Math.max(r.s[hi] - r.s[lo], 1e-6);
  out.lerpVectors(r.p[lo], r.p[hi], k);
  return Math.atan2(r.p[hi].x - r.p[lo].x, r.p[hi].z - r.p[lo].z);
}

/** Eastbound: down the side street, left along Noor's lane, left up the quay. */
export const EAST = (): Route => route([
  new Vector3(-18.4, 0, -55), new Vector3(-18.4, 0, -2.8),
  { centre: new Vector3(-15.4, 0, -2.75), from: Math.PI, to: Math.PI / 2, r: 3 },
  new Vector3(11.5, 0, L.laneE),
  { centre: new Vector3(11.5, 0, L.laneE - 2.5), from: Math.PI / 2, to: 0, r: 2.5 },
  new Vector3(14, 0, -55),
], L.crossing.x0 - 1.3);

/** Westbound: down the quay, right along the far lane, right up the side street. */
export const WEST = (): Route => route([
  new Vector3(12, 0, -55), new Vector3(12, 0, -4.3),
  { centre: new Vector3(10, 0, -4.25), from: 0, to: Math.PI / 2, r: 2 },
  new Vector3(-14.6, 0, L.laneW),
  { centre: new Vector3(-14.6, 0, L.laneW - 2), from: Math.PI / 2, to: Math.PI, r: 2 },
  new Vector3(-16.6, 0, -55),
], L.crossing.x1 + 1.3);

interface Body {
  group: Group;
  wheels: Mesh[];
  radius: number;
  half: number;
  width: number;
  tail: MeshStandardMaterial;
  head: MeshStandardMaterial;
}

/** Pieces of one vehicle, gathered per material and merged so each material draws once. */
class Parts {
  private readonly list: BufferGeometry[] = [];
  constructor(private readonly colours = false) {}

  add(g: BufferGeometry, x = 0, y = 0, z = 0, colour = 0xffffff, rx = 0, ry = 0, rz = 0): this {
    const s = g.index ? g.toNonIndexed() : g.clone();
    for (const n of Object.keys(s.attributes)) if (n !== 'position' && n !== 'normal' && n !== 'color') s.deleteAttribute(n);
    if (!s.attributes.normal) s.computeVertexNormals();
    s.applyMatrix4(m4.compose(v1.set(x, y, z), q1.setFromEuler(e1.set(rx, ry, rz)), v2.set(1, 1, 1)));
    if (this.colours && !s.attributes.color) {
      const c = new Color(colour);
      const n = s.attributes.position.count;
      const a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
      s.setAttribute('color', new Float32BufferAttribute(a, 3));
    }
    this.list.push(s);
    return this;
  }

  box(w: number, h: number, d: number, x: number, y: number, z: number, colour = 0xffffff, bevel = 0.01): this {
    return this.add(bevel > 0 ? new RoundedBoxGeometry(w, h, d, 2, Math.min(bevel, w / 2.01, h / 2.01, d / 2.01)) : new BoxGeometry(w, h, d), x, y, z, colour);
  }

  geometry(): BufferGeometry { return mergeGeometries(this.list)!; }

  mesh(m: Material, shadow = false): Mesh {
    const mesh = new Mesh(this.geometry(), m);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    return mesh;
  }
}

const m4 = new Matrix4();
const q1 = new Quaternion();
const e1 = new Euler();

// Shared by every vehicle: dark glass, black plastic and rubber in vertex colours, the lamps.
const carGlass = new MeshPhysicalMaterial({ color: 0x0a0d11, roughness: 0.04, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.8 });
const trimM = new MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15, envMapIntensity: 0.8 });
const wheelM = new MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.5, envMapIntensity: 0.9 });
const lensM = new MeshStandardMaterial({ color: 0x000000, emissive: 0xfff2dc, emissiveIntensity: 9 });

/** A tyre on an alloy wheel, turning about X: one mesh in vertex colours. */
const wheels = new Map<string, BufferGeometry>();
function wheelGeometry(r: number, w: number): BufferGeometry {
  const key = `${r}${w}`;
  const cached = wheels.get(key);
  if (cached) return cached;
  const p = new Parts(true);
  // Tyre: a lathe of the cross-section, with rounded shoulders and sidewalls.
  const rim = r * 0.68;
  const section: Vector2[] = [];
  for (let i = 0; i <= 12; i++) {
    const a = -Math.PI / 2 + (i / 12) * Math.PI;
    section.push(new Vector2(r - 0.045 + Math.cos(a) * 0.045, Math.sin(a) * (w / 2)));
  }
  section.unshift(new Vector2(rim, -w / 2 + 0.01));
  section.push(new Vector2(rim, w / 2 - 0.01));
  p.add(new LatheGeometry(section, 28), 0, 0, 0, 0x121214, 0, 0, Math.PI / 2);
  for (const side of [-1, 1]) {
    // Recessed dish, then five spokes and a hub cap, flush with the sidewall.
    p.add(new CylinderGeometry(rim, rim, 0.01, 24), side * (w / 2 - 0.05), 0, 0, 0x1c1d20, 0, 0, Math.PI / 2);
    p.add(new CylinderGeometry(rim + 0.004, rim + 0.004, 0.03, 24, 1, true), side * (w / 2 - 0.035), 0, 0, 0x9aa0a6, 0, 0, Math.PI / 2);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      const spoke = new BoxGeometry(0.02, rim * 0.95, r * 0.16).translate(0, rim * 0.5, 0);
      p.add(spoke, side * (w / 2 - 0.03), 0, 0, 0xa8adb2, a, 0, 0);
    }
    p.add(new CylinderGeometry(r * 0.16, r * 0.18, 0.03, 16), side * (w / 2 - 0.025), 0, 0, 0x8d9297, 0, 0, Math.PI / 2);
  }
  const g = p.geometry();
  wheels.set(key, g);
  return g;
}

function wheel(r: number, w: number): Mesh {
  return new Mesh(wheelGeometry(r, w), wheelM);
}

/** Half a tube over a wheel, axis along X, facing in: the dark well seen through an arch. */
function well(r: number, w: number): BufferGeometry {
  const g = new CylinderGeometry(r, r, w, 18, 1, true, 0, Math.PI).scale(1, 1, -1);
  const n = g.attributes.normal.array as Float32Array;
  for (let i = 0; i < n.length; i++) n[i] = -n[i];
  return g;
}

/** Light pool thrown ahead on the wet road. */
function beam(length: number, width: number): Mesh {
  const m = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { power: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
    fragmentShader: /* glsl */`
      varying vec2 vUv; uniform float power;
      void main() {
        float along = vUv.y;
        float spread = 0.18 + along * 0.82;
        float across = abs( vUv.x - 0.5 ) * 2.0 / spread;
        float a = ( 1.0 - smoothstep( 0.55, 1.0, across ) ) * smoothstep( 0.0, 0.12, along ) * pow( 1.0 - along, 1.7 );
        gl_FragColor = vec4( vec3( 1.0, 0.93, 0.8 ) * a * 0.22 * power, 1.0 );
      }`,
  });
  const g = new PlaneGeometry(width, length);
  g.rotateX(-Math.PI / 2);
  g.rotateY(Math.PI);
  g.translate(0, 0, length / 2);
  return new Mesh(g, m);
}

// Vehicles throw no lamp shadow (they would force the lamps to redraw every frame); a soft
// dark patch under each one grounds it instead.
const contactM = new ShaderMaterial({
  transparent: true, depthWrite: false,
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
  fragmentShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vec2 d = abs( vUv - 0.5 ) * 2.0;
      float a = ( 1.0 - smoothstep( 0.55, 1.0, d.x ) ) * ( 1.0 - smoothstep( 0.72, 1.0, d.y ) );
      gl_FragColor = vec4( 0.0, 0.0, 0.0, a * 0.62 );
    }`,
});

function contact(len: number, width: number): Mesh {
  const m = new Mesh(new PlaneGeometry(width + 0.5, len + 0.5).rotateX(-Math.PI / 2), contactM);
  m.position.y = 0.006;
  m.renderOrder = -1;
  return m;
}

/** Extrude a side profile across the width, front toward +Z. */
function across(s: Shape, w: number, bevel: number, steps = 4, curves = 12): BufferGeometry {
  const g = new ExtrudeGeometry(s, { depth: w - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: steps, curveSegments: curves });
  g.translate(0, 0, -(w - bevel * 2) / 2);
  g.rotateY(-Math.PI / 2);
  return g;
}

/** Narrow a body toward its nose and tail and toward its roof, as real bodies are. */
function shapeBody(g: BufferGeometry, h: number, inward: (y: number) => number): BufferGeometry {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const z = p.getZ(i);
    const end = clamp((Math.abs(z) - (h - 0.75)) / 0.75, 0, 1);
    p.setX(i, p.getX(i) * (1 - 0.11 * end * end) * inward(y));
  }
  return g;
}

/** A small rounded hatchback facing +Z, in five batches plus its wheels. */
function car(color: number, seed: number): Body {
  const r = seeded(seed);
  const group = new Group();
  const len = 3.95 + r() * 0.4;
  const width = 1.76;
  const h = len / 2;
  const radius = 0.31;
  const axles = [-h + 0.78, h - 0.82];
  const paintM = new MeshPhysicalMaterial({ color: new Color(color).multiplyScalar(0.62), roughness: 0.32, metalness: 0.5, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.4 });
  const paint = new Parts();
  const trim = new Parts(true);
  const glass = new Parts();
  // Side profile, front at +x: sills, arches, a short bonnet, a raked screen and a hatch.
  // The extrusion's bevel grows the outline by b all round, so the outline is drawn that
  // much inside the finished nose, tail, sills and arches.
  const b = 0.09;
  const arch = 0.41;
  const sill = 0.27;
  const nose = h - b;
  const tail = -h + b;
  const body = new Shape().moveTo(tail + 0.1, sill + b);
  // Each arch leaves the sill line directly, with no step below it for the bevel to grow.
  const lip = Math.asin((sill + b - radius) / (arch + b));
  for (const x of axles) {
    body.lineTo(x - (arch + b) * Math.cos(lip), sill + b);
    body.absarc(x, radius, arch + b, Math.PI - lip, lip, true);
  }
  body.lineTo(nose - 0.2, sill + b)
    .quadraticCurveTo(nose + 0.02, sill + b + 0.01, nose, 0.52).quadraticCurveTo(nose - 0.02, 0.74, nose - 0.46, 0.83)
    .lineTo(h * 0.36, 0.9).lineTo(tail + 0.27, 0.93).quadraticCurveTo(tail + 0.03, 0.93, tail, 0.7).quadraticCurveTo(tail - 0.03, sill + b + 0.02, tail + 0.1, sill + b);
  const top = (y: number): number => 1 - 0.05 * clamp((y - 0.62) / 0.3, 0, 1);
  const shell = toCreasedNormals(shapeBody(across(body, width, b, 6, 24), h, top), 0.7);
  paint.add(shell);
  // Where the finished nose and tail are at a given height, and which way they face there,
  // so lamps, plates and grille sit on the paint rather than inside it.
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
  /** A rounded block lying on the nose or tail, standing proud of the paint by out. */
  const onSkin = (parts: Parts, w: number, ht: number, d: number, x: number, y: number, dir: 1 | -1, out: number, colour = 0xffffff, bevel = 0.01): void => {
    const s = skin(x, y, dir);
    const c = s.n.clone().multiplyScalar(out - d / 2);
    parts.add(new RoundedBoxGeometry(w, ht, d, 2, Math.min(bevel, w / 2.01, ht / 2.01, d / 2.01)), x, y + c.y, s.z + c.z, colour, s.tilt);
  };
  // Glasshouse in paint: the windows sit on it, so the pillars read as body.
  const roofY = 1.34;
  const house = new Shape().moveTo(h * 0.38, 0.86)
    .quadraticCurveTo(h * 0.1, 1.24, -h * 0.08, roofY).lineTo(-h * 0.62, roofY)
    .quadraticCurveTo(-h * 0.86, roofY - 0.04, -h + 0.14, 0.9).lineTo(h * 0.38, 0.86);
  const gw = width - 0.16;
  const taper = (y: number): number => top(y) * (1 - 0.2 * clamp((y - 0.88) / 0.46, 0, 1));
  const cabin = shapeBody(across(house, gw, 0.07, 3), h, taper);
  paint.add(cabin);
  // Side windows lie on the flat of the glasshouse; the screens follow its curved front and back.
  const halfAt = (y: number, z: number): number => {
    const end = clamp((Math.abs(z) - (h - 0.75)) / 0.75, 0, 1);
    return (gw / 2) * taper(y) * (1 - 0.11 * end * end);
  };
  const pane = (outline: [number, number][], side: number): void => {
    const g = new ShapeGeometry(new Shape(outline.map(([z, y]) => new Vector2(z, y))));
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const z = p.getX(i);
      const y = p.getY(i);
      p.setXYZ(i, side * (halfAt(y, z) + 0.004), y, z);
    }
    if (side > 0) g.index!.array.reverse();
    g.deleteAttribute('normal');
    g.computeVertexNormals();
    glass.add(g);
  };
  for (const side of [-1, 1]) {
    pane([[h * 0.3, 0.92], [h * 0.06, 1.24], [-h * 0.08, 1.29], [-h * 0.3, 1.29], [-h * 0.3, 0.94]], side);
    pane([[-h * 0.36, 0.94], [-h * 0.36, 1.29], [-h * 0.6, 1.29], [-h * 0.78, 1.18], [-h * 0.84, 0.97]], side);
  }
  const screen = (a: Vector2, c: Vector2, b: Vector2, from: number, to: number, out: number): void => {
    const pts: number[] = [];
    const n = 8;
    for (let i = 0; i <= n; i++) {
      const t = from + ((to - from) * i) / n;
      const y = (1 - t) ** 2 * a.y + 2 * (1 - t) * t * c.y + t * t * b.y;
      const z = (1 - t) ** 2 * a.x + 2 * (1 - t) * t * c.x + t * t * b.x;
      const dy = 2 * (1 - t) * (c.y - a.y) + 2 * t * (b.y - c.y);
      const dz = 2 * (1 - t) * (c.x - a.x) + 2 * t * (b.x - c.x);
      const l = Math.hypot(dy, dz);
      const ny = (-dz / l) * out;
      const nz = (dy / l) * out;
      const half = halfAt(y, z) - 0.07;
      pts.push(-half, y + ny * 0.075, z + nz * 0.075, half, y + ny * 0.075, z + nz * 0.075);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pts, 3));
    const idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const k = i * 2;
      if (out > 0) idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); else idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
    g.setIndex(idx);
    g.computeVertexNormals();
    glass.add(g);
  };
  screen(new Vector2(h * 0.38, 0.86), new Vector2(h * 0.1, 1.24), new Vector2(-h * 0.08, roofY), 0.06, 0.93, 1);
  screen(new Vector2(-h * 0.62, roofY), new Vector2(-h * 0.86, roofY - 0.04), new Vector2(-h + 0.14, 0.9), 0.12, 0.86, 1);
  // Mirrors, handles, rubbing strips, shut lines.
  for (const x of [-1, 1]) {
    paint.box(0.14, 0.09, 0.07, x * (width / 2 + 0.05), 0.97, h * 0.3, 0xffffff, 0.03);
    trim.box(0.05, 0.05, 0.1, x * (width / 2 + 0.005), 0.95, h * 0.3 + 0.02, 0x111214, 0.02);
    for (const z of [h * 0.02, -h * 0.4]) trim.box(0.02, 0.025, 0.12, x * (width / 2 - 0.012), 0.82, z, 0x8a8f94, 0.008);
    for (const z of [h * 0.34, -h * 0.17]) trim.box(0.006, 0.52, 0.012, x * (width / 2 - 0.006), 0.6, z, 0x060607, 0.002);
    trim.box(0.03, 0.08, len - 2.3, x * (width / 2 - 0.004), 0.36, (axles[0] + axles[1]) / 2, 0x0c0d0e, 0.012);
    // Arch flares in black plastic, and wells so no light shows through.
    for (const z of axles) {
      trim.add(new TorusGeometry(arch + 0.012, 0.026, 6, 18, Math.PI), x * (width / 2 - 0.05), radius, z, 0x0b0b0c, 0, Math.PI / 2, 0);
      trim.add(well(arch - 0.01, width - 0.3), 0, radius, z, 0x050506, 0, 0, Math.PI / 2);
    }
  }
  trim.box(width - 0.3, 0.04, len - 0.7, 0, sill + 0.02, 0, 0x08090a, 0);
  // Grille, lower intake, bumper strips and number plates, each on the paint.
  onSkin(trim, 0.78, 0.13, 0.05, 0, 0.6, 1, 0.012, 0x0b0c0d, 0.02);
  for (let k = 0; k < 3; k++) onSkin(trim, 0.7, 0.012, 0.03, 0, 0.565 + k * 0.035, 1, 0.022, 0x2a2c2f, 0.004);
  onSkin(trim, 1.1, 0.12, 0.06, 0, 0.36, 1, 0.012, 0x0a0a0b, 0.03);
  onSkin(trim, 0.5, 0.11, 0.02, 0, 0.45, 1, 0.024, 0xe8e6dc, 0.006);
  onSkin(trim, 0.5, 0.11, 0.02, 0, 0.57, -1, 0.012, 0xe8e6dc, 0.006);
  onSkin(trim, width - 0.3, 0.13, 0.06, 0, 0.4, -1, 0.02, 0x0b0b0c, 0.03);
  // Lamps: lenses set in dark surrounds, a thin red bar across the hatch.
  const tailM = new MeshStandardMaterial({ color: 0x120000, emissive: 0xff1a0e, emissiveIntensity: 3 });
  const lamps = new Parts();
  const tails = new Parts();
  for (const x of [-1, 1]) {
    onSkin(trim, 0.4, 0.15, 0.05, x * (width / 2 - 0.31), 0.67, 1, 0.012, 0x16181a, 0.03);
    onSkin(lamps, 0.3, 0.075, 0.03, x * (width / 2 - 0.31), 0.672, 1, 0.022, 0xffffff, 0.025);
    onSkin(trim, 0.36, 0.13, 0.05, x * (width / 2 - 0.3), 0.8, -1, 0.012, 0x1a0606, 0.025);
    onSkin(tails, 0.3, 0.09, 0.03, x * (width / 2 - 0.3), 0.8, -1, 0.02, 0xffffff, 0.02);
  }
  onSkin(tails, width - 1.0, 0.02, 0.02, 0, 0.84, -1, 0.015, 0xffffff, 0);
  group.add(paint.mesh(paintM), glass.mesh(carGlass), trim.mesh(trimM), lamps.mesh(lensM), tails.mesh(tailM), contact(len, width));
  const list: Mesh[] = [];
  for (const z of axles) for (const x of [-1, 1]) {
    const w = wheel(radius, 0.21);
    w.position.set(x * (width / 2 - 0.16), radius, z);
    group.add(w);
    list.push(w);
  }
  const pool = beam(9, 3.6);
  pool.position.set(0, 0.012, h - 0.2);
  group.add(pool);
  return { group, wheels: list, radius, half: h, width, tail: tailM, head: lensM };
}

/** Pre-lit colour for the bus interior: the ceiling lamps light tops more than sides. */
function lit(g: BufferGeometry, colour: number): BufferGeometry {
  const c = new Color(colour);
  const n = g.attributes.normal;
  const p = g.attributes.position;
  const a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    // Brightest under the two strips, falling off toward the walls, the floor and the ends.
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const under = Math.exp(-((Math.abs(x) - 0.55) ** 2) / 0.5);
    const ends = 1 - 0.35 * clamp((Math.abs(z) - 3.2) / 2, 0, 1);
    const k = (0.45 + 0.45 * Math.max(n.getY(i), 0) + 0.12 * Math.abs(n.getZ(i))) * (0.35 + 0.65 * clamp((y - 0.3) / 2.2, 0, 1) ** 0.8) * (0.7 + 0.3 * under) * ends;
    a.set([c.r * k, c.g * k, c.b * k], i * 3);
  }
  g.setAttribute('color', new Float32BufferAttribute(a, 3));
  return g;
}

/** Middle of the bus's front doorway along its length, from the centre. */
export const BUS_DOOR = 10.6 / 2 - 1.35;

/** Single-deck town bus facing +Z: a hollow cabin with seats and poles behind the glass, folding doors on the right. */
function bus(): Body & { doors: Group[]; floor: number } {
  const group = new Group();
  const len = 10.6;
  const width = 2.5;
  const h = len / 2;
  const floor = 0.36;
  const paintM = new MeshPhysicalMaterial({ color: 0x1f5c7a, roughness: 0.35, metalness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.12, envMapIntensity: 1.0 });
  const creamM = new MeshPhysicalMaterial({ color: 0xe3ddcc, roughness: 0.4, clearcoat: 0.6, envMapIntensity: 0.9 });
  const paint = new Parts();
  const cream = new Parts();
  const trim = new Parts(true);
  const glass = new Parts();
  const radius = 0.5;
  // The front door sits ahead of the front axle, as on a low-floor town bus.
  const axles = [h - 2.9, -h + 2.6];
  const doorZ = [BUS_DOOR - 0.55, BUS_DOOR + 0.55];
  const sill = 0.3;
  const belt = 1.2;
  const head = 2.5;
  // Lower sides with arches cut for the wheels; the door side is open at the door.
  const side = (x: number, from: number, to: number): void => {
    const s = new Shape().moveTo(from, sill);
    for (const a of [...axles].sort((p, q) => p - q)) {
      if (a < from || a > to) continue;
      // Open down to the sill, so the whole wheel shows below the arch.
      const lip = Math.asin((sill - radius + 0.02) / 0.62);
      s.lineTo(a - 0.62 * Math.cos(lip), sill).absarc(a, radius - 0.02, 0.62, Math.PI - lip, lip, true);
    }
    s.lineTo(to, sill).lineTo(to, belt).lineTo(from, belt).lineTo(from, sill);
    const g = new ExtrudeGeometry(s, { depth: 0.06, bevelEnabled: false, curveSegments: 10 });
    g.translate(0, 0, -0.03).rotateY(-Math.PI / 2);
    paint.add(g, x, 0, 0);
  };
  side(width / 2 - 0.03, -h + 0.05, h - 0.05);
  side(-width / 2 + 0.03, -h + 0.05, doorZ[0]);
  side(-width / 2 + 0.03, doorZ[1], h - 0.05);
  // Window band: pillars between big panes, a band above, the roof.
  for (const x of [-1, 1]) {
    for (let z = -h + 0.1; z < h - 0.3; z += 1.45) {
      if (x < 0 && z > doorZ[0] - 0.1 && z < doorZ[1] + 0.1) continue;
      paint.box(0.07, head - belt, 0.1, x * (width / 2 - 0.03), (belt + head) / 2, z, 0xffffff, 0.02);
    }
    paint.box(0.07, 0.12, len - 0.1, x * (width / 2 - 0.03), belt + 0.06, 0, 0xffffff, 0.02);
    paint.box(0.07, 0.4, len - 0.1, x * (width / 2 - 0.03), head + 0.2, 0, 0xffffff, 0.02);
    cream.box(0.02, 0.12, len - 0.3, x * (width / 2 + 0.005), 1.0, 0, 0xffffff, 0.01);
    trim.add(new TorusGeometry(0.64, 0.04, 6, 20, Math.PI), x * (width / 2 + 0.005), radius - 0.02, axles[0], 0x0a0a0b, 0, Math.PI / 2, 0);
    trim.add(new TorusGeometry(0.64, 0.04, 6, 20, Math.PI), x * (width / 2 + 0.005), radius - 0.02, axles[1], 0x0a0a0b, 0, Math.PI / 2, 0);
    // Wheel wells, so the arch shows a dark housing rather than the lit cabin behind it.
    for (const z of axles) trim.add(well(0.6, 0.62), x * (width / 2 - 0.34), radius - 0.02, z, 0x050506, 0, 0, Math.PI / 2);
    const spans = x > 0 ? [[-h + 0.15, h - 0.15]] : [[-h + 0.15, doorZ[0] - 0.05], [doorZ[1] + 0.05, h - 0.15]];
    for (const [a, b] of spans) glass.add(new PlaneGeometry(b - a, head - belt - 0.1).rotateY(x * Math.PI / 2), x * (width / 2 - 0.01), (belt + head) / 2 + 0.03, (a + b) / 2);
  }
  paint.box(width, 0.14, len, 0, 2.86, 0, 0xffffff, 0.07);
  for (const [a, c] of [[-h + 0.05, axles[1] - 0.66], [axles[1] + 0.66, axles[0] - 0.66], [axles[0] + 0.66, h - 0.05]]) paint.box(width - 0.06, 0.08, c - a, 0, sill - 0.02, (a + c) / 2, 0xffffff, 0.01);
  // Front: lower panel, windscreen, destination box. Back: solid with a small window.
  paint.box(width, belt - sill + 0.1, 0.08, 0, (belt + sill) / 2, h - 0.04, 0xffffff, 0.04);
  paint.box(width, 0.36, 0.08, 0, 2.7, h - 0.04, 0xffffff, 0.04);
  for (const x of [-1, 1]) paint.box(0.1, 1.4, 0.1, x * (width / 2 - 0.05), 1.85, h - 0.05, 0xffffff, 0.03);
  glass.add(new PlaneGeometry(width - 0.2, 1.36), 0, 1.84, h - 0.03);
  paint.box(width, 2.6, 0.08, 0, 1.6, -h + 0.04, 0xffffff, 0.04);
  glass.add(new PlaneGeometry(width - 0.5, 0.7).rotateY(Math.PI), 0, 2.1, -h - 0.005);
  trim.box(width + 0.04, 0.28, 0.12, 0, 0.42, h - 0.02, 0x141516, 0.05);
  trim.box(width + 0.04, 0.28, 0.12, 0, 0.42, -h + 0.02, 0x141516, 0.05);
  trim.box(0.6, 0.13, 0.012, 0, 0.66, h + 0.045, 0xe8e6dc, 0.004);
  // Inside, lit by its own strip lamps: floor, seats in pairs, yellow poles, panels and a cab.
  const cabin = new Parts(true);
  const inner = (g: BufferGeometry, x: number, y: number, z: number, colour: number): void => { cabin.add(lit(g.translate(x, y, z), colour)); };
  inner(new BoxGeometry(width - 0.14, 0.02, len - 0.2), 0, floor, 0, 0x5d6266);
  // Lower walls inside, stopping at the wheel wells and, on the kerb side, at the door.
  for (const x of [-1, 1]) {
    const gaps = [...axles.map((a) => [a - 0.66, a + 0.66]), ...(x < 0 ? [doorZ] : [])].sort((p, q) => p[0] - q[0]);
    let from = -h + 0.15;
    for (const [a, c] of [...gaps, [h - 0.15, h]]) {
      if (a > from + 0.05) inner(new BoxGeometry(0.02, belt - floor, a - from), x * (width / 2 - 0.075), (belt + floor) / 2, (a + from) / 2, 0x6f6d64);
      from = Math.max(from, c);
    }
  }
  // A dark step and riser at the door, up to the cabin floor.
  inner(new BoxGeometry(0.34, 0.03, doorZ[1] - doorZ[0] - 0.06), -width / 2 + 0.22, floor - 0.16, BUS_DOOR, 0x2a2c2e);
  inner(new BoxGeometry(0.02, 0.18, doorZ[1] - doorZ[0] - 0.06), -width / 2 + 0.06, floor - 0.25, BUS_DOOR, 0x141516);
  inner(new BoxGeometry(0.02, 0.16, doorZ[1] - doorZ[0] - 0.06), -width / 2 + 0.39, floor - 0.08, BUS_DOOR, 0x141516);
  inner(new BoxGeometry(width - 0.14, 0.02, len - 0.2), 0, head + 0.02, 0, 0x7a776f);
  for (const x of [-1, 1]) inner(new BoxGeometry(0.16, 0.02, len - 0.6), x * 0.55, head, 0, 0xfff6e0);
  for (let z = -h + 0.9; z < h - 2.2; z += 0.8) {
    for (const x of [-1, 1]) {
      if (axles.some((a) => Math.abs(z - a) < 0.5)) inner(new BoxGeometry(0.9, 0.3, 0.7), x * 0.72, floor + 0.15, z, 0x3a3e42);
      // Two cushions and a backrest each, in worn moquette.
      for (const k of [-1, 1]) {
        inner(new RoundedBoxGeometry(0.42, 0.11, 0.44, 2, 0.04), x * 0.73 + k * 0.22, floor + 0.47, z + 0.05, 0x1d3346);
        inner(new RoundedBoxGeometry(0.42, 0.5, 0.09, 2, 0.04).rotateX(-0.12), x * 0.73 + k * 0.22, floor + 0.8, z - 0.17, 0x1d3346);
      }
      inner(new BoxGeometry(0.88, 0.06, 0.09), x * 0.73, floor + 1.08, z - 0.2, 0x6b6f73);
      inner(new BoxGeometry(0.06, 0.42, 0.06), x * 0.73, floor + 0.21, z + 0.05, 0x2c2f33);
    }
    if (Math.round((z + h) / 0.8) % 2 === 0) for (const x of [-1, 1]) inner(new CylinderGeometry(0.02, 0.02, head - floor, 8), x * 0.27, (head + floor) / 2, z + 0.25, 0xe0b020);
  }
  for (const x of [-1, 1]) inner(new CylinderGeometry(0.015, 0.015, len - 2, 6).rotateX(Math.PI / 2), x * 0.27, head - 0.12, -0.6, 0xe0b020);
  for (const z of [doorZ[0] - 0.15, doorZ[1] + 0.15]) inner(new CylinderGeometry(0.022, 0.022, head - floor, 8), -width / 2 + 0.2, (head + floor) / 2, z, 0xe0b020);
  inner(new BoxGeometry(0.55, 0.5, 0.5), 0.75, floor + 0.25, h - 1.05, 0x2c2f33);
  inner(new RoundedBoxGeometry(0.5, 0.65, 0.09, 2, 0.04), 0.75, floor + 0.85, h - 1.3, 0x1d3346);
  inner(new BoxGeometry(width - 0.3, 0.35, 0.45), 0, floor + 0.6, h - 0.3, 0x1e2023);
  inner(new BoxGeometry(width - 0.14, 0.04, 0.04), 0, belt + 0.1, -h + 0.12, 0x6b6f73);
  const insideM = new MeshBasicMaterial({ vertexColors: true });
  const glassM = new MeshPhysicalMaterial({ color: 0x0c1014, roughness: 0.03, transparent: true, opacity: 0.34, envMapIntensity: 2.2, depthWrite: false });
  group.add(paint.mesh(paintM, true), cream.mesh(creamM), trim.mesh(trimM), cabin.mesh(insideM), glass.mesh(glassM));
  const sign = painted(512, 64, (c) => {
    c.fillStyle = '#050505';
    c.fillRect(0, 0, 512, 64);
    c.fillStyle = '#ffb21e';
    c.font = `700 44px ${SIGN}`;
    c.fillText('7', 18, 48);
    c.font = `500 38px ${SIGN}`;
    c.fillText('Saltmarsh Lane', 90, 46);
  });
  const destination = new Mesh(new PlaneGeometry(width - 0.5, 0.26), new MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: sign, emissiveIntensity: 2.2 }));
  destination.position.set(0, 2.7, h + 0.002);
  group.add(destination);
  // Folding doors on the kerb side (buses here open on the right, -X).
  const doors: Group[] = [];
  const doorM = new MeshPhysicalMaterial({ color: 0x0b0e10, roughness: 0.05, transparent: true, opacity: 0.4, envMapIntensity: 1.4, depthWrite: false });
  const frameM = plain(0x14181b, 0.4, 0.5);
  // Two leaves hinged at the doorway's edges, meeting in the middle when shut; they swing in.
  const leaf = (doorZ[1] - doorZ[0]) / 2;
  for (const k of [0, 1]) {
    const d = new Group();
    const toward = k ? 1 : -1;
    d.add(at(slab(0.03, 2.1, leaf - 0.02, doorM, 0.01), 0, 0, toward * leaf / 2));
    d.add(at(slab(0.04, 2.14, 0.04, frameM, 0.01), 0, 0, toward * (leaf - 0.02)));
    d.add(at(slab(0.04, 2.14, 0.04, frameM, 0.01), 0, 0, toward * 0.02));
    d.position.set(-width / 2 + 0.03, floor + 0.98, k ? doorZ[0] : doorZ[1]);
    group.add(d);
    doors.push(d);
  }
  const list: Mesh[] = [];
  for (const z of axles) for (const x of [-1, 1]) {
    const w = wheel(radius, 0.3);
    w.position.set(x * (width / 2 - 0.2), radius, z);
    group.add(w);
    list.push(w);
  }
  const tailM = new MeshStandardMaterial({ color: 0x100000, emissive: 0xff1a0e, emissiveIntensity: 3 });
  const lamps = new Parts();
  const tails = new Parts();
  for (const x of [-1, 1]) {
    lamps.box(0.32, 0.12, 0.03, x * (width / 2 - 0.3), 0.72, h + 0.005, 0xffffff, 0.03);
    tails.box(0.14, 0.5, 0.03, x * (width / 2 - 0.12), 0.95, -h - 0.005, 0xffffff, 0.02);
  }
  group.add(lamps.mesh(lensM), tails.mesh(tailM));
  const pool = beam(11, 4.2);
  pool.position.set(0, 0.012, h - 0.2);
  group.add(pool);
  return { group, wheels: list, radius, half: h, width, tail: tailM, head: lensM, doors, floor };
}

export interface Walkerish { position: Vector3 }

interface Vehicle {
  id: number;
  body: Body;
  route: Route | null;
  s: number;
  v: number;
  /** Where the vehicle wants to stop, e.g. a bus stop; Infinity for none. */
  hold: number;
  blocker: Blocker;
  braking: boolean;
}

export type Phase = 'cars' | 'amber' | 'clearing' | 'walk' | 'flash' | 'closing';

/** Signal timing for the crossing: a press of the button shortens the wait. */
export class Crossing {
  phase: Phase = 'cars';
  t = 0;
  requested = false;
  readonly durations: Record<Phase, number> = { cars: 16, amber: 2.6, clearing: 1.4, walk: 7.5, flash: 3.6, closing: 1.6 };

  get walk(): boolean { return this.phase === 'walk'; }
  /** Whether stepping onto the road is allowed right now. */
  get mayStart(): boolean { return this.phase === 'walk'; }
  get carsGo(): boolean { return this.phase === 'cars'; }

  update(dt: number): void {
    this.t += dt;
    const order: Phase[] = ['cars', 'amber', 'clearing', 'walk', 'flash', 'closing'];
    const minCars = 7;
    const long = this.phase === 'cars' ? (this.requested && this.t > minCars ? 0 : this.durations.cars) : this.durations[this.phase];
    if (this.t >= long) {
      this.phase = order[(order.indexOf(this.phase) + 1) % order.length];
      this.t = 0;
      if (this.phase === 'walk') this.requested = false;
    }
  }

  reset(): void { this.phase = 'cars'; this.t = 4; this.requested = false; }
}

export interface Traffic {
  group: Group;
  crossing: Crossing;
  /** Everything that moves for the mirror and the bake. */
  update: (dt: number, people: Walkerish[]) => void;
  reset: () => void;
  bus: {
    state: 'away' | 'arriving' | 'stopped' | 'leaving';
    /** Point outside the front door, on the pavement. */
    door: Vector3;
    /** Height of the cabin floor above the road. */
    floor: number;
    /** Whether a point on the ground is inside the bus, while it is out. */
    inside: (x: number, z: number) => boolean;
    /** A point given in the bus's own frame (x across, z toward the front), in the world. */
    toWorld: (x: number, z: number, out: Vector3) => Vector3;
    /** Someone is stepping aboard: the bus stops blocking its doorway. */
    boarding: boolean;
    call: () => void;
    depart: () => void;
    open: number;
    group: Group;
  };
  /** Stop spawning ordinary cars, e.g. during a cut. */
  calm: boolean;
}

/** Modest traffic: a handful of cars on two routes, one bus, all patient with people. */
export function traffic(world: CollisionWorld): Traffic {
  const group = new Group();
  const crossing = new Crossing();
  const east = EAST();
  const west = WEST();
  const colours = [0x8c2f2a, 0x2f4f6a, 0xb5b2a8, 0x3b4a3a, 0x1d1f22];
  const vehicles: Vehicle[] = [];
  const make = (body: Body, i: number): Vehicle => {
    group.add(body.group);
    body.group.visible = false;
    const blocker = world.box(`car${i}`, 0, -100, body.width + 0.1, body.half * 2 + 0.1);
    blocker.enabled = false;
    return { id: i, body, route: null, s: 0, v: 0, hold: Infinity, blocker, braking: false };
  };
  for (let i = 0; i < 5; i++) vehicles.push(make(car(colours[i], i + 3), i));
  const b = bus();
  const theBus = make(b, 99);
  vehicles.push(theBus);
  // The bus stands tall at the kerb beside people: the camera stays out of it.
  theBus.blocker.y1 = 3.1;
  theBus.blocker.blocksCamera = true;
  const r = seeded(5);
  let nextSpawn = 2;
  let turn = 0;
  // The bus stops with its front door at the west end of the far shelter.
  const STOP_S = (() => {
    const centre = L.farShelter.x0 + 0.5 + (b.half - 1.35);
    for (let i = 0; i < west.p.length; i++) if (west.p[i].z < -1.5 && west.p[i].x < centre && west.p[i].x < 9) return west.s[i];
    return west.length / 2;
  })();
  const door = new Vector3();
  const api: Traffic['bus'] = {
    state: 'away', door, open: 0, group: b.group, floor: b.floor, boarding: false,
    inside: (x, z) => {
      if (!theBus.route) return false;
      const g = b.group;
      const dx = x - g.position.x;
      const dz = z - g.position.z;
      const s = Math.sin(g.rotation.y);
      const c = Math.cos(g.rotation.y);
      return Math.abs(dx * c - dz * s) < b.width / 2 - 0.04 && Math.abs(dx * s + dz * c) < b.half;
    },
    toWorld: (x, z, out) => b.group.localToWorld(out.set(x, 0, z)),
    call: () => {
      if (api.state !== 'away') return;
      // Start out in the fog up the quay, not a minute away.
      launch(theBus, west, 24);
      theBus.hold = STOP_S;
      api.state = 'arriving';
    },
    depart: () => {
      if (api.state !== 'stopped') return;
      api.state = 'leaving';
    },
  };

  const launch = (v: Vehicle, route: Route, s: number): void => {
    v.route = route;
    v.s = s;
    v.v = route.limit[0] * 0.8;
    v.hold = Infinity;
    v.body.group.visible = true;
  };

  const place = (v: Vehicle): void => {
    const yaw = sample(v.route!, v.s, v1);
    v.body.group.position.set(v1.x, 0, v1.z);
    v.body.group.rotation.y = yaw;
    v.blocker.x = v1.x;
    v.blocker.z = v1.z;
    v.blocker.yaw = yaw;
    v.blocker.enabled = Math.abs(v1.z) < 12 && v1.x > -21 && v1.x < 18 && !(v === theBus && api.boarding);
  };

  /** Distance along the route from the front bumper to the first thing in the way. */
  const clearance = (v: Vehicle, people: Walkerish[], others: Vehicle[]): number => {
    const route = v.route!;
    const front = v.s + v.body.half;
    let best = Infinity;
    const look = 16;
    for (let d = 0; d < look; d += 0.5) {
      sample(route, front + d, v2);
      for (const p of people) {
        // People on the raised pavement are no obstacle; anyone on the carriageway is.
        const { x, z } = p.position;
        if ((z > L.road.z1 + 0.05 || z < L.road.z0 - 0.05) && x > L.side.x1 + 0.05 && x < L.quay.x0 - 0.05) continue;
        // Nor is anyone beside or behind the bonnet: waiting for them would block them in.
        const yaw = v.body.group.rotation.y;
        if ((x - v.body.group.position.x) * Math.sin(yaw) + (z - v.body.group.position.z) * Math.cos(yaw) < v.body.half - 0.25) continue;
        if (Math.hypot(x - v2.x, z - v2.z) < v.body.width / 2 + 0.75) { best = Math.min(best, d); break; }
      }
      if (best <= d) break;
      for (const o of others) {
        if (o === v || !o.route) continue;
        const yaw = o.body.group.rotation.y;
        const fx = Math.sin(yaw);
        const fz = Math.cos(yaw);
        for (const k of [-0.8, 0, 0.8]) {
          const px = o.body.group.position.x + fx * k * o.body.half;
          const pz = o.body.group.position.z + fz * k * o.body.half;
          if (Math.hypot(px - v2.x, pz - v2.z) < 1.25) {
            // Two cars facing off at a junction: the newer one waits.
            if (o.id > v.id && Math.abs(Math.sin(yaw - v.body.group.rotation.y)) > 0.5 && d > 2) continue;
            best = Math.min(best, d);
          }
        }
      }
      if (best <= d) break;
    }
    return best;
  };

  /** How deep somebody would stand in the car's outline with the car `s` along its way, metres; 0 or less is clear. */
  const overlap = (v: Vehicle, s: number, p: { x: number; z: number }): number => {
    const yaw = sample(v.route!, s, v2);
    const dx = p.x - v2.x;
    const dz = p.z - v2.z;
    const along = Math.abs(dx * Math.sin(yaw) + dz * Math.cos(yaw)) - v.blocker.hd;
    const across = Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw)) - v.blocker.hw;
    const out = along > 0 && across > 0 ? Math.hypot(along, across) : Math.max(along, across);
    return BODY_RADIUS - out;
  };

  const drive = (v: Vehicle, dt: number, people: Walkerish[]): void => {
    const route = v.route!;
    const front = v.s + v.body.half;
    let target = route.limit[Math.min(route.limit.length - 1, Math.round((v.s / route.length) * (route.limit.length - 1)))];
    const brakeTo = (gap: number): void => { target = Math.min(target, Math.sqrt(2 * 3.2 * Math.max(0, gap)) * 0.9); };
    // Stop line: stop on red and on amber when there is room to.
    const toLine = route.stopAt - front;
    // Never roll onto the zebra while somebody is on it or stepping off the kerb.
    const onZebra = people.some((p) => p.position.x > L.crossing.x0 - 0.7 && p.position.x < L.crossing.x1 + 0.7 && p.position.z > L.road.z0 - 0.5 && p.position.z < L.road.z1 + 0.5);
    if (toLine > 0.3 && onZebra) brakeTo(toLine - 0.4);
    if (toLine > -0.5 && !crossing.carsGo) {
      const canStop = toLine > (v.v * v.v) / (2 * 4.5) || crossing.phase !== 'amber';
      if (canStop) brakeTo(toLine - 0.4);
    }
    const ahead = clearance(v, people, vehicles);
    if (ahead < Infinity) brakeTo(ahead - 1.6);
    if (v.hold < Infinity) brakeTo(v.hold - v.s);
    v.v = target > v.v ? Math.min(target, v.v + 2.0 * dt) : Math.max(target, v.v - 6.5 * dt);
    v.braking = target < v.v + 0.3 && v.v < route.limit[0] && (ahead < 14 || toLine < 12 || v.hold < Infinity);
    // Nobody is ever shoved along: if the next bit of road would push the body into somebody
    // standing beside it or on the bend, the driver stands on the brake and waits.
    const step = v.v * dt;
    if (step > 0 && people.some((p) => overlap(v, v.s + step, p.position) > Math.max(0.01, overlap(v, v.s, p.position)))) v.v = 0;
    else v.s += step;
    for (const w of v.body.wheels) w.rotation.x += (v.v * dt) / v.body.radius;
    v.body.tail.emissiveIntensity = damp(v.body.tail.emissiveIntensity, v.braking || v.v < 0.2 ? 9 : 3, 8, dt);
  };

  return {
    group, crossing, bus: api, calm: false,
    update(dt, people) {
      crossing.update(dt);
      nextSpawn -= dt;
      if (nextSpawn <= 0 && !this.calm) {
        const free = vehicles.find((v) => !v.route && v !== theBus);
        const lane = turn++ % 2 === 0 ? east : west;
        sample(lane, 0, v2);
        const blocked = vehicles.some((v) => v.route === lane && v.s < 12) || people.some((p) => Math.hypot(p.position.x - v2.x, p.position.z - v2.z) < 9);
        if (free && !blocked) launch(free, lane, 0);
        nextSpawn = 5 + r() * 9;
      }
      for (const v of vehicles) {
        if (!v.route) continue;
        if (v === theBus && api.state === 'stopped') {
          api.open = Math.min(1, api.open + dt / 1.2);
        } else {
          if (v === theBus) {
            api.open = Math.max(0, api.open - dt / 1.0);
            if (api.state === 'leaving' && api.open <= 0) v.hold = Infinity;
            if (api.state === 'leaving' && api.open > 0) v.hold = v.s;
          }
          drive(v, dt, people);
        }
        if (v === theBus && api.state === 'arriving' && Math.abs(v.s - STOP_S) < 0.05 && v.v < 0.05) api.state = 'stopped';
        if (v.s >= v.route.length - 0.5) {
          v.route = null;
          v.body.group.visible = false;
          v.blocker.enabled = false;
          if (v === theBus) api.state = 'away';
          continue;
        }
        place(v);
      }
      for (const [i, d] of b.doors.entries()) d.rotation.y = (i ? 1 : -1) * api.open * 1.45;
      if (theBus.route) b.group.localToWorld(door.set(-b.width / 2 - 0.55, 0, BUS_DOOR));
    },
    reset() {
      for (const v of vehicles) { v.route = null; v.body.group.visible = false; v.blocker.enabled = false; v.v = 0; }
      api.state = 'away';
      api.open = 0;
      api.boarding = false;
      crossing.reset();
      nextSpawn = 1.5;
      turn = 0;
      this.calm = false;
    },
  };
}
