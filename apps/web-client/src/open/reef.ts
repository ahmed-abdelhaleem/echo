import {
  BufferAttribute, BufferGeometry, Color, CylinderGeometry, DataTexture, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry,
  InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshStandardMaterial, Object3D, PlaneGeometry, Quaternion, RGBAFormat,
  ShaderMaterial, SphereGeometry, SRGBColorSpace, Vector3, Vector4, type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { AIR } from '../places/town-sky-dome';
import type { Quality } from '../render/pixels';
import type { Disposables } from './dispose';
import { patch } from './patch';
import type { Point, Rect } from './types';
import { random, type Water } from './water';

/**
 * The living reef of Marsa Sadaf (design 1.5): coral heads of nine kinds in the colours they
 * have in clear water a couple of metres down (tans and olives, and among them raspberry and
 * lilac bushes, mustard pillars, yellow scrolls, tables with blue growing rims), giant clams
 * that close when a hand waves near them, an anemone with its two Red Sea clownfish, clouds of
 * orange-pink anthias, striped sergeant majors, a parrotfish pair, a blue-spotted ray on the sand
 * and, some afternoons, a hawksbill turtle along the drop-off. Nothing can be touched, taken or
 * stood on.
 *
 * Everything is instanced and drawn through the water's tint, so it turns blue with distance
 * like the bed it stands on. Heads and rock are shared out by `cover` (`scatter`), each kind
 * in two versions: the full one within a dozen metres of the eye, a low one beyond, and under
 * water nothing past what can be seen (`LOD`). Fish swim in the vertex shader round at most 12
 * group centres that the CPU steers, and keep 1.2 m from the swimmer; clouds of anthias that
 * are out of her sight move to the heads beside her, and by night the fish are in the coral.
 * The surface mirrors the reef from below (`fromAbove`). The whole reef is hidden beyond `near` metres.
 */

/** What can be found on the reef: the journal's "Seen on the reef" list, in the order it is shown. */
export const REEF_KINDS = [
  'anthias', 'sergeant-major', 'parrotfish', 'clownfish', 'anemone', 'giant-clam',
  'blue-spotted-ray', 'hawksbill', 'brain-coral', 'table-coral', 'staghorn-coral', 'sea-fan',
] as const;
export type ReefKind = typeof REEF_KINDS[number];

/** The nine shapes the corals are made from. */
export const CORAL_SHAPES = ['brain', 'boulder', 'table', 'staghorn', 'finger', 'pillar', 'plate', 'fan', 'leather'] as const;
export type CoralShape = typeof CORAL_SHAPES[number];

export interface ReefOptions {
  water: Water;
  /** Height of the bed. */
  bed(x: number, z: number): number;
  /** How thickly coral grows here, 0 (none) to 1. */
  cover(x: number, z: number): number;
  /** Where coral may grow. */
  area: Rect;
  /** Coral heads; design 1.5 says about 700. */
  heads: number;
  /**
   * Mounds of old reef rock that the living heads grow on, so the crest reads as reef and not
   * as sand with corals on it: about one per 4 m² where `cover` is high. 0 for none.
   */
  rock: number;
  /** Giant clams among the heads. */
  clams: number;
  /**
   * Giant clams at exact points, besides those: each sits on whatever the reef has there (rock
   * or the bed), or at `y` when the place has put something of its own under it (the height of
   * the clam's foot); room is kept clear of coral round it, so somebody led to it finds it.
   * They are the first of the reef's clams (`census` lists them first).
   */
  clamsAt?: readonly (Point & { y?: number })[];
  /** The anemone with its pair of clownfish. */
  anemone: Point;
  /** Where the blue-spotted ray rests on the sand. */
  ray: Point;
  /** The turtle's loop along the drop-off, at its depth, or null for a stretch without one. */
  turtle: readonly (Point & { y: number })[] | null;
  seed: number;
  own: Disposables;
  quality?: () => Quality;
  /** No coral is taller than this below the water's level, so a swimmer's body always clears it. Default 0.6 m. */
  clear?: number;
  /** Hidden when the eye is further than this from the area. Default 90 m. */
  near?: number;
}

export interface Reef {
  readonly group: Group;
  /**
   * Every frame. `camera` is the one the picture is drawn with (its place and the way it looks);
   * `swimmer` is the body to keep away from (null when nobody is in the water); `looking` is true
   * while her face is in the water ("Look under"): only then does anything count as seen.
   */
  update(dt: number, now: number, camera: Object3D, swimmer: Vector3 | null, looking: boolean): void;
  /** A hand moved here: clams within 1.5 m close. Returns how many closed. */
  wave(at: Vector3): number;
  /** Kinds seen so far while looking under, in the order they were first seen. */
  seen(): ReefKind[];
  /** Where each thing on the reef is, for tests and tools. */
  readonly census: { kind: ReefKind | CoralShape; at: Vector3 }[];
}

// ---------------------------------------------------------------- what can be seen

/** Close enough and in front of the eye to count as seen: within 7 m and 50 degrees of where it looks. */
export const SIGHT = { reach: 7, cos: Math.cos((50 * Math.PI) / 180) } as const;

/**
 * Which kinds come into view now, given the eye, the way it looks and what is where. Pure, so the
 * journal's rule can be tested: nothing counts unless the face is in the water.
 */
export function spot(things: readonly { kind: ReefKind; at: Vector3 }[], eye: Vector3, forward: Vector3, looking: boolean, have: ReadonlySet<ReefKind>): ReefKind[] {
  if (!looking) return [];
  const out: ReefKind[] = [];
  const to = new Vector3();
  for (const t of things) {
    if (have.has(t.kind) || out.includes(t.kind)) continue;
    to.subVectors(t.at, eye);
    const d = to.length();
    if (d > SIGHT.reach) continue;
    if (d < 0.5 || to.dot(forward) / d >= SIGHT.cos) out.push(t.kind);
  }
  return out;
}

// ---------------------------------------------------------------- clams

/** How long a clam stays shut after a wave, and how fast it moves. Seconds. */
export const CLAM = { reach: 1.5, shut: 5, close: 0.25, open: 2.5 } as const;

/** Every clam's opening, 0 shut to 1 open. A wave within 1.5 m shuts it quickly; it opens again slowly after 5 s. */
export class Clams {
  readonly open: Float32Array;
  private readonly wait: Float32Array;

  constructor(readonly at: readonly Vector3[]) {
    this.open = new Float32Array(at.length).fill(1);
    this.wait = new Float32Array(at.length);
  }

  wave(p: Vector3): number {
    let n = 0;
    this.at.forEach((c, i) => {
      if (c.distanceTo(p) <= CLAM.reach) {
        if (this.wait[i] <= 0) n++;
        this.wait[i] = CLAM.shut;
      }
    });
    return n;
  }

  update(dt: number): void {
    for (let i = 0; i < this.open.length; i++) {
      if (this.wait[i] > 0) {
        this.wait[i] -= dt;
        this.open[i] = Math.max(0, this.open[i] - dt / CLAM.close);
      } else this.open[i] = Math.min(1, this.open[i] + dt / CLAM.open);
    }
  }
}

// ---------------------------------------------------------------- fish groups

/** Butterflyfish swim the reef in pairs but are not one of the journal's kinds. */
type FishKind = 'anthias' | 'sergeant-major' | 'parrotfish' | 'clownfish' | 'butterflyfish';
const FISH_CODE: Record<FishKind, number> = { anthias: 0, 'sergeant-major': 1, parrotfish: 2, clownfish: 3, butterflyfish: 4 };

/** The journal's kinds that are fish. */
const FISH_KINDS: ReadonlySet<ReefKind> = new Set<ReefKind>(['anthias', 'sergeant-major', 'parrotfish', 'clownfish']);

/** The instance colour of a shape with nothing placed: never drawn, but the attribute must exist. */
const WHITE = new Color(0xffffff);

/** A shoal's centre, steered on the CPU: it drifts about its home and gives way to a swimmer. */
export class Shoal {
  readonly at: Vector3;
  private readonly phase: number;
  /** When it last took a new home, seconds; `grown` runs from 0 to 1 over the two seconds after. */
  private since = -100;
  grown = 1;

  constructor(readonly kind: FishKind, readonly home: Vector3, readonly spread: number, readonly count: number, seed: number, private readonly roam = 1.2) {
    this.at = home.clone();
    this.phase = seed * 17.3;
  }

  /**
   * Anthias live over one coral head and dart into it when something large comes by. So a cloud
   * that is out of sight can as well be the one over the head beside the swimmer: this moves
   * the shoal's home there, and it comes up out of the coral over two seconds.
   */
  settle(home: Vector3, now: number): void {
    this.home.copy(home);
    this.since = now;
    this.grown = 0;
  }

  /** Fish keep 1.2 m from a swimmer: the shoal itself slides away from one closer than its spread plus that. */
  update(now: number, swimmer: Vector3 | null): void {
    this.grown = Math.min(Math.max((now - this.since) / 2, 0), 1);
    const t = now * 0.07 + this.phase;
    this.at.set(
      this.home.x + Math.sin(t) * this.roam + Math.sin(t * 2.3 + 1) * this.roam * 0.3,
      this.home.y + Math.sin(t * 1.7 + 2) * 0.15,
      this.home.z + Math.cos(t * 0.8) * this.roam + Math.sin(t * 1.9 + 4) * this.roam * 0.3,
    );
    if (!swimmer) return;
    const keep = this.spread + 1.2;
    const dx = this.at.x - swimmer.x;
    const dz = this.at.z - swimmer.z;
    const d = Math.hypot(dx, dz);
    if (d < keep) {
      const push = keep - d;
      const [ux, uz] = d > 1e-3 ? [dx / d, dz / d] : [1, 0];
      this.at.x += ux * push;
      this.at.z += uz * push;
    }
    // Below the swimmer, never up into the body.
    this.at.y = Math.min(this.at.y, swimmer.y - 0.6);
  }
}

/** Clouds of anthias kept round a swimmer, and how near a head must be to hold one. Metres. */
export const ANTHIAS = { clouds: 3, from: 1.6, to: 5, gone: 8.5 } as const;

/**
 * The head a far-off cloud of anthias should move to, if any: among the tops within reach of
 * the swimmer and not yet taken, the one nearest 2.6 m from her and ahead of her look. Pure.
 */
export function nextHead(tops: readonly Vector3[], swimmer: Vector3, forward: Vector3, taken: readonly Vector3[]): Vector3 | null {
  let best: Vector3 | null = null;
  let score = Infinity;
  for (const t of tops) {
    const dx = t.x - swimmer.x;
    const dz = t.z - swimmer.z;
    const d = Math.hypot(dx, dz);
    if (d < ANTHIAS.from || d > ANTHIAS.to) continue;
    if (taken.some((h) => Math.hypot(h.x - t.x, h.z - t.z) < 2.2)) continue;
    const ahead = d > 1e-3 ? (dx * forward.x + dz * forward.z) / d : 0;
    const k = Math.abs(d - 2.6) - ahead * 1.2;
    if (k < score) { score = k; best = t; }
  }
  return best;
}

// ---------------------------------------------------------------- the reef

export function reef(o: ReefOptions): Reef {
  const { water } = o;
  const r = random(o.seed);
  const group = new Group();
  group.name = 'reef';
  const quality = o.quality ?? ((): Quality => 'high');
  const census: Reef['census'] = [];
  const clear = water.level - (o.clear ?? 0.6);
  const near = o.near ?? 90;

  // --- corals
  // Rock first, so the living heads can sit on it.
  const base = o.rock > 0 ? rock(o, random(o.seed + 5), clear) : null;
  if (base) group.add(...base.meshes);
  const ground = base ? base.ground : o.bed;
  const fixed = o.clamsAt ?? [];
  const coral = corals({ ...o, bed: ground }, r, clear, census, fixed);
  group.add(...coral.meshes);

  // --- clams: first those asked for at exact points, then the rest set among the heads on the crest
  const clamAt: Vector3[] = [];
  for (const p of fixed) {
    clamAt.push(new Vector3(p.x, p.y ?? ground(p.x, p.z), p.z));
    census.push({ kind: 'giant-clam', at: clamAt[clamAt.length - 1] });
  }
  for (let i = 0, tries = 0; i < o.clams && tries < o.clams * 60; tries++) {
    const x = o.area.x0 + r() * (o.area.x1 - o.area.x0);
    const z = o.area.z0 + r() * (o.area.z1 - o.area.z0);
    if (r() > o.cover(x, z)) continue;
    const y = ground(x, z);
    if (y > clear - 0.2 || y < water.level - 6) continue;
    clamAt.push(new Vector3(x, y, z));
    census.push({ kind: 'giant-clam', at: clamAt[clamAt.length - 1] });
    i++;
  }
  const clams = new Clams(clamAt);
  const clamMesh = clamField(o, clamAt, r);
  group.add(clamMesh.mesh);

  // --- anemone and its clownfish
  const anemoneY = o.bed(o.anemone.x, o.anemone.z);
  const anemoneAt = new Vector3(o.anemone.x, anemoneY, o.anemone.z);
  group.add(anemone(o, anemoneAt));
  census.push({ kind: 'anemone', at: anemoneAt });

  // --- shoals: anthias over the tallest heads, sergeant majors above the crest, a parrotfish pair, the clownfish
  const tall = coral.tops.slice().sort((a, b) => b.y - a.y);
  const shoals: Shoal[] = [];
  const pick = (k: number): Vector3 => tall[Math.min(Math.floor(k * tall.length), tall.length - 1)] ?? new Vector3((o.area.x0 + o.area.x1) / 2, water.level - 2, (o.area.z0 + o.area.z1) / 2);
  const above = (p: Vector3, h: number): Vector3 => new Vector3(p.x, Math.min(p.y + h, water.level - 0.7), p.z);
  // Twelve centres in all (architecture 9.2): six clouds of anthias, two of sergeant majors, the
  // parrotfish pair, the clownfish and two pairs of butterflyfish.
  for (let i = 0; i < 6; i++) shoals.push(new Shoal('anthias', above(pick(0.02 + i * 0.075), 0.6), 1.0, 75, i + 1, 0.6));
  const clouds = shoals.filter((s) => s.kind === 'anthias');
  for (let i = 0; i < 2; i++) shoals.push(new Shoal('sergeant-major', above(pick(0.12 + i * 0.3), 0.5), 1.6, 14, i + 10, 2.5));
  shoals.push(new Shoal('parrotfish', above(pick(0.3), 0.25), 0.7, 2, 21, 7));
  shoals.push(new Shoal('clownfish', above(anemoneAt, 0.22), 0.22, 2, 31, 0.08));
  for (let i = 0; i < 2; i++) shoals.push(new Shoal('butterflyfish', above(pick(0.2 + i * 0.35), 0.35), 0.35, 2, 41 + i, 3.5));
  for (const s of shoals) if (s.kind !== 'butterflyfish') census.push({ kind: s.kind, at: s.at });
  const fishMesh = fish(o, shoals, r);
  group.add(fishMesh.mesh);

  // --- the ray on the sand, and the turtle
  const rayAt = new Vector3(o.ray.x, o.bed(o.ray.x, o.ray.z) + 0.04, o.ray.z);
  group.add(ray(o, rayAt, r() * Math.PI * 2));
  census.push({ kind: 'blue-spotted-ray', at: rayAt });
  const turtleMesh = o.turtle && o.turtle.length > 1 ? turtle(o) : null;
  if (turtleMesh) {
    group.add(turtleMesh.mesh);
    census.push({ kind: 'hawksbill', at: turtleMesh.at });
  }

  // What the journal can be told about, from what is drawn.
  const things: { kind: ReefKind; at: Vector3 }[] = census.filter((c): c is { kind: ReefKind; at: Vector3 } => (REEF_KINDS as readonly string[]).includes(c.kind));
  const coralKind: Partial<Record<CoralShape, ReefKind>> = { brain: 'brain-coral', table: 'table-coral', staghorn: 'staghorn-coral', fan: 'sea-fan' };
  for (const c of census) { const k = coralKind[c.kind as CoralShape]; if (k) things.push({ kind: k, at: c.at }); }

  // What the surface mirrors from below: the reef from straight above.
  if (water.mirror) water.mirror(o.own.add(fromAbove(o.area, base?.placed ?? [], coral.placed)), o.area);

  const have = new Set<ReefKind>();
  const order: ReefKind[] = [];
  const forward = new Vector3();
  const sorted = new Vector3(0, 1e6, 0);
  let reached = Infinity;
  let lookAgain = 0;
  let cloudAgain = 0;
  const body = new Vector3();
  const update = (dt: number, now: number, eye: Object3D, at: Vector3 | null, looking: boolean): void => {
    const camera = eye.position;
    // A swimmer is carried at the water line, whatever height her place on the bed says.
    const swimmer = at ? body.set(at.x, Math.max(at.y, water.level - 0.4), at.z) : null;
    const dx = Math.max(o.area.x0 - camera.x, 0, camera.x - o.area.x1);
    const dz = Math.max(o.area.z0 - camera.z, 0, camera.z - o.area.z1);
    group.visible = Math.hypot(dx, dz) < near;
    if (!group.visible) return;
    // Which heads are drawn in full, and under water which are drawn at all: sorted again when
    // the eye has moved a metre or has gone through the surface.
    const reach = water.view.under ? LOD.sight : Infinity;
    if (sorted.distanceToSquared(camera) > 1 || reach !== reached) {
      sorted.copy(camera);
      reached = reach;
      coral.sort(camera, reach);
      base?.sort(camera, reach);
    }
    clams.update(dt);
    clamMesh.set(clams.open);
    // Anthias where the swimmer is: a cloud that is out of her sight moves to a head beside her,
    // one every half second, until three are round her.
    cloudAgain -= dt;
    if (swimmer && cloudAgain <= 0) {
      cloudAgain = 0.5;
      const far = (s: Shoal): number => Math.hypot(s.home.x - swimmer.x, s.home.z - swimmer.z);
      const close = clouds.filter((s) => far(s) <= ANTHIAS.to + 1);
      if (close.length < ANTHIAS.clouds) {
        const idle = clouds.filter((s) => far(s) > ANTHIAS.gone).sort((a, b) => far(b) - far(a))[0];
        eye.getWorldDirection(forward);
        const head = idle ? nextHead(coral.tops, swimmer, forward, close.map((s) => s.home)) : null;
        if (idle && head) idle.settle(above(head, 0.45), now);
      }
    }
    for (const s of shoals) s.update(now, swimmer);
    fishMesh.update(now, swimmer, quality());
    turtleMesh?.update(now);
    // Four looks a second are plenty for a list.
    lookAgain -= dt;
    if (lookAgain <= 0) {
      lookAgain = 0.25;
      eye.getWorldDirection(forward);
      // By night the fish are in the coral and cannot be seen; what does not swim still can.
      const awake = ((water.tint.uniforms.uWDim?.value as number | undefined) ?? 1) > 0.55;
      for (const k of spot(awake ? things : things.filter((t) => !FISH_KINDS.has(t.kind)), camera, forward, looking, have)) { have.add(k); order.push(k); }
    }
  };
  return {
    group, update, census,
    wave: (at) => clams.wave(at),
    seen: () => order.slice(),
  };
}

// ---------------------------------------------------------------- the reef from above

/**
 * A small picture of the reef seen from straight above, about four texels to the metre: rock
 * as grey-brown patches, every coral head a disc of its own colour, clear where there is only
 * sand. The water's surface mirrors it from below (`Water.mirror`); nothing else reads it.
 */
export function fromAbove(area: Rect, rocks: readonly Placed[], corals: Record<CoralShape, Placed[]>): DataTexture {
  const w = Math.min(512, Math.max(8, Math.ceil((area.x1 - area.x0) * 4)));
  const h = Math.min(512, Math.max(8, Math.ceil((area.z1 - area.z0) * 4)));
  const data = new Uint8Array(w * h * 4);
  const sx = w / (area.x1 - area.x0);
  const sz = h / (area.z1 - area.z0);
  const disc = (x: number, z: number, rx: number, rz: number, c: Color, strength: number): void => {
    const cx = (x - area.x0) * sx;
    const cz = (z - area.z0) * sz;
    const ax = Math.max(rx * sx, 0.8);
    const az = Math.max(rz * sz, 0.8);
    const srgb = [c.r, c.g, c.b].map((v) => Math.round(Math.min(Math.max(v, 0), 1) ** (1 / 2.2) * 255));
    for (let j = Math.max(0, Math.floor(cz - az)); j <= Math.min(h - 1, Math.ceil(cz + az)); j++) {
      for (let i = Math.max(0, Math.floor(cx - ax)); i <= Math.min(w - 1, Math.ceil(cx + ax)); i++) {
        const d = Math.hypot((i + 0.5 - cx) / ax, (j + 0.5 - cz) / az);
        if (d >= 1) continue;
        const a = Math.min(1, (1 - d) * 2.5) * strength;
        const k = (j * w + i) * 4;
        for (let ch = 0; ch < 3; ch++) data[k + ch] = Math.round(data[k + ch] + (srgb[ch] - data[k + ch]) * a);
        data[k + 3] = Math.max(data[k + 3], Math.round(a * 255));
      }
    }
  };
  const tone = new Color();
  const size = (m: Matrix4): [number, number] => [Math.hypot(m.elements[0], m.elements[2]), Math.hypot(m.elements[8], m.elements[10])];
  for (const p of rocks) { const [a, b] = size(p.m); disc(p.m.elements[12], p.m.elements[14], Math.max(a, b) * 0.5, Math.max(a, b) * 0.5, tone.copy(p.base).multiplyScalar(0.6), 0.9); }
  for (const k of CORAL_SHAPES) {
    // How wide each shape is seen from above, as a share of its metre.
    const wide = k === 'table' ? 0.52 : k === 'brain' || k === 'boulder' ? 0.46 : k === 'fan' ? 0.2 : 0.32;
    for (const p of corals[k]) { const [a, b] = size(p.m); disc(p.m.elements[12], p.m.elements[14], a * wide, b * wide, tone.copy(p.base).lerp(p.tip, 0.3), 1); }
  }
  const t = new DataTexture(data, w, h, RGBAFormat);
  t.colorSpace = SRGBColorSpace;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- corals

/** Where each point is in the world and in its own coral, for patterns that must be the same size on every head however it is scaled. */
const WORLD_UV = /* glsl */ `
  vec4 coralWorld = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    coralWorld = instanceMatrix * coralWorld;
  #endif
  vCoralWorld = ( modelMatrix * coralWorld ).xyz;
  vCoralLocal = position;
`;

/** Small value noise for the corals' own patterns (the water's has other names). */
const CORAL_NOISE = /* glsl */ `
float coralHash( vec3 p ) { p = fract( p * 0.1031 ); p += dot( p, p.zyx + 31.32 ); return fract( ( p.x + p.y ) * p.z ); }
float coralNoise( vec3 p ) {
  vec3 i = floor( p ); vec3 f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( coralHash( i ), coralHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( coralHash( i + vec3( 0, 1, 0 ) ), coralHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( coralHash( i + vec3( 0, 0, 1 ) ), coralHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( coralHash( i + vec3( 0, 1, 1 ) ), coralHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
// Distance to the nearest of a jittered grid of points: round cells, for polyps and pores.
// Points sit in the middle half of their cells, so the nearest is always among the eight round p.
float coralCells( vec3 p ) {
  vec3 i = floor( p - 0.5 ); vec3 f = p - i;
  float d = 9.0;
  for ( int z = 0; z <= 1; z++ ) for ( int y = 0; y <= 1; y++ ) for ( int x = 0; x <= 1; x++ ) {
    vec3 o = vec3( x, y, z );
    vec3 h = vec3( coralHash( i + o ), coralHash( i + o + 17.1 ), coralHash( i + o + 31.7 ) );
    d = min( d, length( o + 0.25 + h * 0.5 - f ) );
  }
  return d;
}
`;

/**
 * The surface of each kind, as a height in metres over its shape (read for the light, as a bump
 * map would be) and a shade for its colour. Living coral has no photo on it: its look is its
 * polyps, the brain coral's meandering valleys, the table's radiating branches and pale tips.
 */
const CORAL_SURFACE: Record<CoralShape, string> = {
  // Meandering ridges and valleys a couple of centimetres apart, pale ridges over darker valleys.
  brain: `
    vec3 q = p * 1.0;
    float warp = coralNoise( q * 48.0 ) * 5.5 + coralNoise( q * 16.0 ) * 4.0;
    float m = sin( dot( q, vec3( 0.71, 0.33, 0.62 ) ) * 210.0 + warp * 3.2 );
    h = 0.0045 * m;
    shade = 0.66 + 0.42 * smoothstep( -0.6, 0.8, m );`,
  // Porites: lumpy, with a fine pale fuzz of polyps over it.
  boulder: `
    float c = coralCells( p * 70.0 );
    float lumps = coralNoise( p * 9.0 );
    float pol = smoothstep( 0.4, 0.12, c );
    h = 0.0014 * pol + 0.008 * lumps;
    shade = 0.8 + 0.16 * lumps + 0.16 * pol;`,
  // A plate of branches fused side by side, running out from the foot to pale growing tips at
  // the rim; its top bristles with branchlets a centimetre apart.
  table: `
    float c = coralCells( p * 85.0 );
    float tips = smoothstep( 0.55, 0.12, c );
    float ribs = 0.5 + 0.5 * sin( vGrow.x * 44.0 + coralNoise( p * 8.0 ) * 5.0 );
    float out_ = smoothstep( 0.15, 1.0, vGrow.y );
    h = 0.003 * tips * smoothstep( -0.3, 0.6, n.y ) + 0.005 * ribs * out_;
    shade = ( 0.68 + 0.42 * tips ) * ( 0.8 + 0.24 * ribs * out_ );`,
  // Corallites: small cups along the branches.
  staghorn: `
    float c = coralCells( p * 95.0 );
    h = 0.0016 * smoothstep( 0.4, 0.15, c );
    shade = 0.86 + 0.2 * smoothstep( 0.4, 0.15, c );`,
  // Stylophora: every branch knobbly with small warts, each with its polyp.
  finger: `
    float c = coralCells( p * 62.0 );
    float wart = smoothstep( 0.5, 0.14, c );
    h = 0.0035 * wart;
    shade = 0.8 + 0.3 * wart;`,
  pillar: `
    float c = coralCells( p * 80.0 );
    h = 0.0018 * smoothstep( 0.42, 0.1, c ) + 0.004 * coralNoise( p * 14.0 );
    shade = 0.88 + 0.18 * smoothstep( 0.42, 0.1, c );`,
  // Foliose plates: fine ridges running round toward the growing edge, and polyps between.
  plate: `
    float c = coralCells( p * 80.0 );
    float rings = sin( vGrow.y * 46.0 + coralNoise( p * 12.0 ) * 2.0 );
    h = 0.0014 * rings - 0.0012 * smoothstep( 0.35, 0.1, c );
    shade = 0.84 + 0.1 * rings + 0.14 * smoothstep( 0.35, 0.1, c );`,
  // A gorgonian is all net: see CORAL_CUT.
  fan: `
    shade = 1.0;`,
  // Leather coral: soft wrinkles, and a pelt of polyps that open and close in slow patches.
  leather: `
    float c = coralCells( p * 75.0 );
    float wr = coralNoise( p * 30.0 );
    float open = 0.55 + 0.45 * sin( uWTime * 0.7 + coralNoise( p * 2.5 ) * 9.0 );
    float pol = smoothstep( 0.46, 0.1, c ) * smoothstep( -0.1, 0.5, n.y ) * open;
    h = 0.002 * wr + 0.004 * pol;
    shade = 0.78 + 0.16 * wr + 0.34 * pol;`,
};

/** Kinds with holes in them: the fan's net. `l` is the point in the coral's own frame. */
const CORAL_CUT: Partial<Record<CoralShape, string>> = {
  fan: `
    // A net of fine branches: the edges between cells, thicker toward the stem.
    vec2 f = l.xy * vec2( 15.0, 12.0 );
    vec3 g = vec3( f, 0.0 );
    float a = coralCells( g );
    float b = coralCells( g + vec3( 0.0, 0.0, 0.47 ) );
    float edge = abs( a - b );
    float stem = smoothstep( 0.05, 0.0, abs( l.x ) ) * step( l.y, 0.5 );
    float ray = smoothstep( 0.012, 0.0, abs( fract( atan( l.x, l.y - 0.05 ) * 2.4 ) - 0.5 ) * length( l.xy ) );
    if ( edge > 0.09 + 0.05 * ( 1.0 - l.y ) && stem < 0.5 && ray < 0.5 ) discard;`,
};

/**
 * Colours of a Red Sea reef in clear water at a couple of metres, where red is not yet lost:
 * raspberry and lilac bushes, mustard fire coral, yellow scrolls and boulders, lavender mounds,
 * tan tables with blue or violet growing rims, red and purple fans. About one head in three
 * is vivid; the rest are the tans and olives that make the vivid ones read. sRGB.
 */
const CORAL_COLOURS: Record<CoralShape, { base: number[]; tip: number[] }> = {
  brain: { base: [0xc8a040, 0xa8a848, 0xb88a48, 0x8fa050, 0xcf9a5a], tip: [0xe8e0a0, 0xd4e09a, 0xf0d8a8] },
  boulder: { base: [0xd0a83c, 0xa98bc0, 0xc09850, 0xb8b04c, 0xc98a8a, 0xb8905c], tip: [0xf0d880, 0xd8c0f0, 0xf0c8c0] },
  table: { base: [0x9a7c50, 0x8c8a58, 0xa08060, 0x7c7a8c, 0xb08a5c], tip: [0xa8c8f0, 0xc4a8f0, 0xf0e8c8, 0xf4b8d0] },
  staghorn: { base: [0xc0a070, 0xb89468, 0x8fa0c8, 0xc48ac0, 0xd8c070], tip: [0x8cc8ff, 0xd0a0ff, 0xfff0c0, 0xffb0d0] },
  finger: { base: [0xe0709a, 0xd88ab0, 0xc070b8, 0xe8a070, 0xc8b070, 0x9a80c8], tip: [0xffd0e0, 0xfbe0ee, 0xf8e8c8] },
  pillar: { base: [0xd4a830, 0xc89c38, 0xd8b450], tip: [0xfff4d0, 0xf8f0c0] },
  plate: { base: [0xc8c040, 0xa8b048, 0x9a7ab0, 0xb09050], tip: [0xf0f0a0, 0xd8e8a0, 0xd8b8e8] },
  fan: { base: [0xc04878, 0xb070c4, 0xd86040, 0x9478c0, 0xe09040], tip: [0xf098b8, 0xe0a8f0, 0xf8b070] },
  leather: { base: [0xb8b070, 0xc8b480, 0xa8a868, 0xd0a8a0], tip: [0xf0ecb0, 0xe8f0c0, 0xf8e0d0] },
};

/** Where each shape grows: weights on the crest's top and down the wall. */
const ZONES: Record<CoralShape, { top: number; wall: number; size: [number, number] }> = {
  brain: { top: 3, wall: 1.2, size: [0.4, 1.6] },
  boulder: { top: 2, wall: 1.5, size: [0.6, 2.4] },
  table: { top: 2.5, wall: 1, size: [0.7, 1.9] },
  staghorn: { top: 2.6, wall: 0.6, size: [0.55, 1.2] },
  finger: { top: 2.5, wall: 0.8, size: [0.45, 0.9] },
  pillar: { top: 0.8, wall: 1, size: [0.5, 1.1] },
  plate: { top: 0.8, wall: 2.5, size: [0.6, 1.4] },
  fan: { top: 0.3, wall: 2.5, size: [0.6, 1.5] },
  leather: { top: 1.6, wall: 1.5, size: [0.5, 1.0] },
};

/**
 * Share `count` things out over an area by how thickly they grow (`cover`, 0..1): each cell of
 * a metre and a half gets its fair share, rounded up or down by chance, at random points inside
 * it. Thrown at random over the whole area instead, a small patch (one coral head out in a
 * lagoon) got nothing and the crest got bare stretches beside thickets.
 */
export function scatter(area: Rect, cover: (x: number, z: number) => number, count: number, r: () => number, place: (x: number, z: number) => void): void {
  const nx = Math.max(1, Math.round((area.x1 - area.x0) / 1.5));
  const nz = Math.max(1, Math.round((area.z1 - area.z0) / 1.5));
  const cw = (area.x1 - area.x0) / nx;
  const cd = (area.z1 - area.z0) / nz;
  const w = new Float32Array(nx * nz);
  let total = 0;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    // The middle and four points round it: a patch narrower than a cell still counts.
    let c = 0;
    for (const [u, v] of [[0.5, 0.5], [0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8]]) c += Math.max(cover(area.x0 + (i + u) * cw, area.z0 + (j + v) * cd), 0);
    w[j * nx + i] = c / 5;
    total += c / 5;
  }
  if (total <= 0) return;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const n = Math.floor((count * w[j * nx + i]) / total + r());
    for (let k = 0; k < n; k++) {
      // A few tries to land where something does grow, for cells that are only partly covered.
      for (let t = 0; t < 6; t++) {
        const x = area.x0 + (i + r()) * cw;
        const z = area.z0 + (j + r()) * cd;
        if (cover(x, z) > 0) { place(x, z); break; }
      }
    }
  }
}

/** One coral or lump of rock, placed. */
interface Placed { m: Matrix4; base: Color; tip: Color }

/**
 * Nearer than `near` metres a head is drawn in full; it goes back to its far version past `far`.
 * Two distances, so one at the line does not flicker. An eye under water sees nothing past
 * `sight` (at 45 m a twentieth of a coral's own light is left), so nothing past it is drawn then.
 */
export const LOD = { near: 11, far: 13, sight: 45 } as const;

/**
 * One kind of thing in two versions: the full one for the heads round the eye, and one of a
 * quarter of the triangles or fewer with a plain surface for all the rest. Two draws; which head is in
 * which is sorted out again whenever the eye has moved a metre.
 */
function twoDeep(own: Disposables, name: string, shape: { near: BufferGeometry; far: BufferGeometry }, material: { near: Material; far: Material }, list: Placed[]): { meshes: InstancedMesh[]; sort(eye: Vector3, reach?: number): void } {
  const n = Math.max(list.length, 1);
  const make = (g: BufferGeometry, m: Material, label: string): InstancedMesh => {
    g.setAttribute('tipColor', new InstancedBufferAttribute(new Float32Array(n * 3), 3));
    const mesh = own.add(new InstancedMesh(g, m, n));
    // A kind nobody placed still has its program compiled with the place; the shader reads the instance colour.
    mesh.setColorAt(0, WHITE);
    mesh.count = 0;
    mesh.name = label;
    mesh.receiveShadow = true;
    return mesh;
  };
  const near = make(shape.near, material.near, name);
  const far = make(shape.far, material.far, `${name} far`);
  const flat = new Float32Array(list.length * 16);
  const at = new Float32Array(list.length * 3);
  list.forEach((p, i) => { p.m.toArray(flat, i * 16); at.set([p.m.elements[12], p.m.elements[13], p.m.elements[14]], i * 3); });
  const isNear = new Uint8Array(list.length);
  const put = (mesh: InstancedMesh, k: number, i: number): void => {
    (mesh.instanceMatrix.array as Float32Array).set(flat.subarray(i * 16, i * 16 + 16), k * 16);
    const p = list[i];
    (mesh.instanceColor!.array as Float32Array).set([p.base.r, p.base.g, p.base.b], k * 3);
    (mesh.geometry.attributes.tipColor.array as Float32Array).set([p.tip.r, p.tip.g, p.tip.b], k * 3);
  };
  const sort = (eye: Vector3, reach = Infinity): void => {
    let a = 0;
    let b = 0;
    for (let i = 0; i < list.length; i++) {
      const d = Math.hypot(at[i * 3] - eye.x, at[i * 3 + 1] - eye.y, at[i * 3 + 2] - eye.z);
      isNear[i] = d < (isNear[i] ? LOD.far : LOD.near) ? 1 : 0;
      if (isNear[i]) put(near, a++, i); else if (d < reach) put(far, b++, i);
    }
    for (const [mesh, count] of [[near, a], [far, b]] as const) {
      mesh.count = count;
      // An empty draw still costs its program and its uniforms.
      mesh.visible = count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
      mesh.geometry.attributes.tipColor.needsUpdate = true;
    }
  };
  // Everything far to begin with: that is also the sphere that holds them all, kept for both.
  sort(new Vector3(0, 1e6, 0), Infinity);
  far.computeBoundingSphere();
  near.boundingSphere = far.boundingSphere!.clone();
  near.boundingSphere.radius += 1;
  return { meshes: [near, far], sort };
}

function corals(o: ReefOptions, r: () => number, clear: number, census: Reef['census'], keepOff: readonly Point[]): { meshes: InstancedMesh[]; tops: Vector3[]; placed: Record<CoralShape, Placed[]>; sort(eye: Vector3, reach?: number): void } {
  const { own, water } = o;
  const shapes = CORAL_SHAPES.map((k) => ({ near: own.add(coralShape(k, random(o.seed + k.length * 13))), far: own.add(coralShape(k, random(o.seed + k.length * 13), 'far')) }));
  const placed: Record<CoralShape, Placed[]> = Object.fromEntries(CORAL_SHAPES.map((k) => [k, []])) as never;
  const tops: Vector3[] = [];
  const m = new Matrix4();
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const tilt = new Vector3();
  const height = shapes.map((g) => { g.near.computeBoundingBox(); g.far.computeBoundingBox(); return Math.max(g.near.boundingBox!.max.y, g.far.boundingBox!.max.y); });
  scatter(o.area, o.cover, o.heads, r, (x, z) => {
    // Room is kept for what was put at an exact point (a clam somebody is to be shown).
    if (keepOff.some((p) => Math.hypot(p.x - x, p.z - z) < 0.75)) return;
    const y = o.bed(x, z);
    const deep = water.level - y;
    if (deep < 0.9) return;
    // Steep bed: the wall of the drop-off.
    const slope = Math.hypot(o.bed(x + 0.5, z) - o.bed(x - 0.5, z), o.bed(x, z + 0.5) - o.bed(x, z - 0.5));
    const wall = slope > 0.6 || deep > 3;
    const weights = CORAL_SHAPES.map((k) => (wall ? ZONES[k].wall : ZONES[k].top));
    let pickW = r() * weights.reduce((a, b) => a + b, 0);
    let k = 0;
    while (pickW > weights[k] && k < weights.length - 1) pickW -= weights[k++];
    const shape = CORAL_SHAPES[k];
    const [s0, s1] = ZONES[shape].size;
    let s = s0 + r() * (s1 - s0);
    // Never up into a swimmer.
    s = Math.min(s, (clear - y) / height[k]);
    if (s < s0 * 0.4) return;
    // Upright on gentle ground; on the wall, leaning out from it toward the light.
    tilt.set((r() - 0.5) * 0.25, 1, (r() - 0.5) * 0.25);
    if (wall) tilt.x += Math.min(slope, 2) * 0.25;
    tilt.normalize();
    q.setFromUnitVectors(up, tilt).multiply(new Quaternion().setFromAxisAngle(up, r() * Math.PI * 2));
    m.compose(new Vector3(x, y - 0.06 * s, z), q, new Vector3(s * (0.85 + r() * 0.3), s * (0.85 + r() * 0.3), s * (0.85 + r() * 0.3)));
    const col = CORAL_COLOURS[shape];
    const base = new Color(col.base[Math.floor(r() * col.base.length)]).multiplyScalar(0.9 + r() * 0.2);
    const tip = new Color(col.tip[Math.floor(r() * col.tip.length)]);
    placed[shape].push({ m: m.clone(), base, tip });
    const top = new Vector3(x, y + height[k] * s, z);
    tops.push(top);
    census.push({ kind: shape, at: top });
  });
  const base = own.add(new MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 }));
  const kinds = CORAL_SHAPES.map((k, i) => {
    const soft = k === 'fan' || k === 'leather';
    const cut = CORAL_CUT[k];
    const material = (fine: boolean): Material => {
      const made = patch(base, 'coral', fine ? k : `${k}-far`, (shader) => {
        shader.uniforms.uWTime = water.tint.uniforms.uWTime;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nattribute float tip;\nattribute float shade;\nattribute vec2 grow;\nattribute vec3 tipColor;\nvarying float vTipK;\nvarying float vShade;\nvarying vec2 vGrow;\nvarying vec3 vTipColor;\nvarying vec3 vCoralWorld;\nvarying vec3 vCoralLocal;\nuniform float uWTime;')
          .replace('#include <project_vertex>', `${WORLD_UV}\n#include <project_vertex>`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>
          vTipK = tip;
          vShade = shade;
          vGrow = grow;
          vTipColor = tipColor;
          ${soft ? `// Soft corals lean with the surge, more toward the top, and the fan ripples across.
          float ph = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 1.3;
          float surge = sin( uWTime * 0.8 + ph ) + 0.35 * sin( uWTime * 1.9 + ph * 2.1 + position.x * 6.0 );
          float bend = position.y * position.y * ${k === 'fan' ? '0.2' : '0.16'};
          transformed.${k === 'fan' ? 'z' : 'x'} += surge * bend;
          transformed.${k === 'fan' ? 'x' : 'z'} += sin( uWTime * 0.6 + ph * 1.7 ) * bend * 0.4;
          ${k === 'leather' ? '// The cap\'s folded rim lifts and falls as the water passes.\n          transformed.y += sin( uWTime * 1.1 + ph + grow.x * 3.0 ) * 0.018 * grow.y * grow.y;' : ''}` : ''}`);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\nvarying float vTipK;\nvarying float vShade;\nvarying vec2 vGrow;\nvarying vec3 vTipColor;\nvarying vec3 vCoralWorld;\nvarying vec3 vCoralLocal;\n${CORAL_NOISE}`)
          .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
  vec3 l = vCoralLocal;
  ${cut ? `{ ${cut} }` : ''}`)
          .replace('#include <color_fragment>', `#include <color_fragment>
  diffuseColor.rgb = mix( diffuseColor.rgb, vTipColor * ( diffuseColor.rgb / max( vColor.rgb, vec3( 0.02 ) ) ), vTipK );
  // Deep in a thicket and under a plate the light hardly reaches.
  diffuseColor.rgb *= vShade;`)
          .replace('#include <normal_fragment_maps>', fine ? `#include <normal_fragment_maps>
  {
    // The kind's own surface, as a height read for the light; it fades out before it is finer than a pixel.
    vec3 p = vCoralWorld;
    vec3 n = normalize( inverseTransformDirection( normal, viewMatrix ) );
    float h = 0.0;
    float shade = 1.0;
    float seen = length( vViewPosition );
    ${CORAL_SURFACE[k]}
    float keep = 1.0 - smoothstep( 2.5, 9.0, seen );
    h *= keep;
    diffuseColor.rgb *= mix( 0.93, shade, 0.4 + 0.6 * keep );
    // Living tissue is a little translucent: at its edges against the water it glows in its tip's colour.
    float fringe = pow( 1.0 - abs( dot( normalize( vViewPosition ), normal ) ), 2.5 );
    diffuseColor.rgb = mix( diffuseColor.rgb, vTipColor, fringe * 0.3 * keep );
    vec3 sx = dFdx( -vViewPosition );
    vec3 sy = dFdy( -vViewPosition );
    vec3 r1 = cross( sy, normal );
    vec3 r2 = cross( normal, sx );
    float det = dot( sx, r1 );
    vec3 grad = sign( det ) * ( dFdx( h ) * r1 + dFdy( h ) * r2 );
    normal = normalize( abs( det ) * normal - grad );
  }` : `#include <normal_fragment_maps>
  // Far off the surface is finer than a pixel: only its mean darkening is left.
  diffuseColor.rgb *= 0.93;`);
      });
      if (soft || cut) made.side = DoubleSide;
      return water.under(own.add(made));
    };
    // Two draws per shape: blocks of reef per draw were tried (16 m), and the extra draws cost
    // more than the triangles they let the frustum skip.
    const two = twoDeep(own, `coral ${k}`, shapes[i], { near: material(true), far: material(false) }, placed[k]);
    // The fan's net is cut in its colour pass only: its shadow would be a solid sheet. The thin
    // branching corals cast little shadow and cost a lot in the shadow pass; far off only the
    // big round and flat ones still cast theirs.
    const [near, far] = two.meshes;
    near.castShadow = k !== 'fan' && k !== 'staghorn' && k !== 'finger';
    far.castShadow = k === 'table' || k === 'boulder' || k === 'brain';
    return two;
  });
  return { meshes: kinds.flatMap((t) => t.meshes), tops, placed, sort: (eye, reach) => { for (const t of kinds) t.sort(eye, reach); } };
}

/**
 * The reef's framework: old coral rock in low, knobbed, undercut heaps, sunk into the sand at
 * their feet, brown-grey with olive turf, a little pink crust and small colonies. Heaps lie in
 * groups of two to five that run into each other, as a reef's base does; never one cushion
 * alone on bare sand. Two instanced draws (near and far).
 */
function rock(o: ReefOptions, r: () => number, clear: number): { meshes: InstancedMesh[]; placed: Placed[]; ground(x: number, z: number): number; sort(eye: Vector3, reach?: number): void } {
  const { own, water } = o;
  const shape = { near: own.add(rubble(random(o.seed + 71), 'near')), far: own.add(rubble(random(o.seed + 71), 'far')) };
  const tones = [0x8c8064, 0x7e7c5c, 0x9a8a6c, 0x887458, 0x7a8060, 0xa08e74];
  const mats: Placed[] = [];
  const lumps: { x: number; z: number; y: number; h: number; ax: number; az: number; c: number; s: number }[] = [];
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  scatter(o.area, (x, z) => { const c = o.cover(x, z); return c < 0.3 ? 0 : c; }, o.rock, r, (x, z) => {
    const y = o.bed(x, z);
    const w = 0.6 + r() * 1.3;
    const d = w * (0.5 + r() * 0.5);
    const h = Math.min(0.16 + r() * 0.3, Math.max(clear - y - 0.5, 0.05), w * 0.4);
    const yaw = r() * Math.PI * 2;
    q.setFromAxisAngle(up, yaw);
    mats.push({ m: new Matrix4().compose(new Vector3(x, y - 0.1, z), q, new Vector3(w, h, d)), base: new Color(tones[Math.floor(r() * tones.length)]), tip: new Color(0xb08a8c) });
    lumps.push({ x, z, y: y - 0.1, h, ax: w / 2, az: d / 2, c: Math.cos(yaw), s: Math.sin(yaw) });
  });
  const base = own.add(new MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }));
  const material = (fine: boolean): Material => water.under(own.add(patch(base, 'reef-rock', fine ? 'v3' : 'v3-far', (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float tip;\nattribute vec3 tipColor;\nvarying float vTipK;\nvarying vec3 vTipColor;\nvarying vec3 vCoralWorld;\nvarying vec3 vCoralLocal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vTipK = tip; vTipColor = tipColor;')
      .replace('#include <project_vertex>', `${WORLD_UV}\n#include <project_vertex>`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vTipK;\nvarying vec3 vTipColor;\nvarying vec3 vCoralWorld;\nvarying vec3 vCoralLocal;\n${CORAL_NOISE}`)
      .replace('#include <color_fragment>', fine ? `#include <color_fragment>
  {
    vec3 p = vCoralWorld;
    // Turf: a fine olive-brown fuzz, darker in the hollows; pink coralline crust in thin patches;
    // small colonies here and there. Nothing pale and nothing bigger than a hand: a rock, not a cushion with blotches.
    float big = coralNoise( p * 3.1 );
    float mid = coralNoise( p * 13.0 );
    float fine = coralNoise( p * 47.0 );
    diffuseColor.rgb *= mix( vec3( 0.66, 0.66, 0.52 ), vec3( 0.98, 0.93, 0.8 ), smoothstep( 0.25, 0.75, big * 0.6 + mid * 0.4 ) );
    float crust = smoothstep( 0.64, 0.8, mid * 0.6 + fine * 0.4 ) * smoothstep( 0.35, 0.65, big );
    diffuseColor.rgb = mix( diffuseColor.rgb, vTipColor * ( 0.8 + 0.3 * fine ), crust * 0.4 );
    vec3 cell = floor( p * 5.5 + coralNoise( p * 6.0 ) );
    float pick = coralHash( cell + 5.3 );
    float colonyAt = smoothstep( 0.62, 0.8, coralNoise( p * 14.0 + cell ) ) * step( 0.5, pick );
    vec3 colony = pick < 0.62 ? vec3( 0.74, 0.62, 0.3 ) : pick < 0.74 ? vec3( 0.46, 0.54, 0.26 ) : pick < 0.87 ? vec3( 0.62, 0.42, 0.66 ) : vec3( 0.78, 0.4, 0.34 );
    diffuseColor.rgb = mix( diffuseColor.rgb, colony * ( 0.85 + 0.3 * coralNoise( p * 60.0 ) ), colonyAt * 0.55 );
    diffuseColor.rgb *= 0.78 + 0.36 * fine;
    // Hollows and the undercut foot are dark; sand has drifted against the very bottom.
    float up = smoothstep( -0.12, 0.3, vCoralLocal.y );
    diffuseColor.rgb *= 0.5 + 0.5 * up;
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.66, 0.6, 0.47 ), ( 1.0 - smoothstep( -0.16, -0.02, vCoralLocal.y ) ) * ( 0.4 + 0.5 * mid ) );
  }` : `#include <color_fragment>
  diffuseColor.rgb *= vec3( 0.74, 0.72, 0.6 ) * ( 0.5 + 0.5 * smoothstep( -0.12, 0.3, vCoralLocal.y ) );`)
      .replace('#include <normal_fragment_maps>', fine ? `#include <normal_fragment_maps>
  {
    vec3 p = vCoralWorld;
    float h = ( coralNoise( p * 12.0 ) * 0.016 + coralNoise( p * 37.0 ) * 0.006 ) * ( 1.0 - smoothstep( 4.0, 12.0, length( vViewPosition ) ) );
    vec3 sx = dFdx( -vViewPosition );
    vec3 sy = dFdy( -vViewPosition );
    vec3 r1 = cross( sy, normal );
    vec3 r2 = cross( normal, sx );
    float det = dot( sx, r1 );
    normal = normalize( abs( det ) * normal - sign( det ) * ( dFdx( h ) * r1 + dFdy( h ) * r2 ) );
  }` : '#include <normal_fragment_maps>');
  })));
  const two = twoDeep(own, 'reef rock', shape, { near: material(true), far: material(false) }, mats);
  // Low mounds: their shadows are small and would cost as much again as drawing them.
  for (const mesh of two.meshes) mesh.castShadow = false;
  // The top of the rock where there is some (a cap of a squashed sphere, as `rubble` is before
  // its knobs), else the bed. Lumps are bucketed by 4 m cells so a lookup reads only a few.
  const cells = new Map<string, typeof lumps>();
  const cell = (x: number, z: number): string => `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
  for (const l of lumps) {
    for (let i = Math.floor((l.x - 2) / 4); i <= Math.floor((l.x + 2) / 4); i++) {
      for (let j = Math.floor((l.z - 2) / 4); j <= Math.floor((l.z + 2) / 4); j++) {
        const k = `${i},${j}`;
        cells.set(k, [...(cells.get(k) ?? []), l]);
      }
    }
  }
  const ground = (x: number, z: number): number => {
    let y = o.bed(x, z);
    for (const l of cells.get(cell(x, z)) ?? []) {
      const dx = x - l.x;
      const dz = z - l.z;
      const u = (dx * l.c - dz * l.s) / l.ax;
      const v = (dx * l.s + dz * l.c) / l.az;
      const rr = u * u + v * v;
      if (rr < 1) y = Math.max(y, l.y + l.h * (0.95 * Math.sqrt(1 - rr) - 0.1));
    }
    return y;
  };
  return { meshes: two.meshes, placed: mats, ground, sort: two.sort };
}

/**
 * A lump of old reef rock a metre across and a metre high (scaled flat when placed): an uneven
 * heap with knobs and hollows at several sizes, widest a little above its foot and cut in
 * under, so it throws a dark line where it meets the sand.
 */
function rubble(r: () => number, detail: CoralDetail): BufferGeometry {
  const g = detail === 'near' ? new SphereGeometry(0.5, 13, 7, 0, Math.PI * 2, 0, Math.PI * 0.62) : new SphereGeometry(0.5, 6, 3, 0, Math.PI * 2, 0, Math.PI * 0.62);
  g.deleteAttribute('uv');
  const s = [r() * 9, r() * 9, r() * 9];
  displace(g, (v) => {
    const n = (f: number, k: number): number => Math.sin(v.x * f + s[k]) * Math.sin(v.z * f * 1.17 + s[(k + 1) % 3]) * Math.sin(v.y * f * 0.83 + s[(k + 2) % 3]);
    // Big unevenness first (it is not round), then knobs, then pits.
    const bump = n(2.6, 2) * 0.3 + n(5, 0) * 0.22 + (detail === 'near' ? n(11, 1) * 0.12 + n(23, 2) * 0.05 : 0);
    const out = 1 + bump;
    v.x *= out;
    v.z *= out;
    v.y = v.y * 1.9 * (1 + bump * 0.8) - 0.12;
    // Cut in under: the foot is narrower than the body above it.
    const foot = Math.min(Math.max((v.y + 0.12) / 0.2, 0), 1);
    v.x *= 0.82 + 0.18 * foot;
    v.z *= 0.82 + 0.18 * foot;
  });
  // Pale only where the very top is worn; the rest is turf.
  return finish(g, (v) => v.y * 1.2 - 0.3);
}

/**
 * Give every point of a part how far toward its tip colour it is, how much light reaches it
 * (open faces 1, the heart of a thicket and the underside of a plate less), and texture
 * coordinates in metres.
 */
function finish(g: BufferGeometry, tip: (p: Vector3) => number, open?: (p: Vector3, n: Vector3) => number): BufferGeometry {
  if (!g.attributes.normal) g.computeVertexNormals();
  const p = g.attributes.position;
  const nm = g.attributes.normal;
  const t = new Float32Array(p.count);
  const shade = new Float32Array(p.count);
  const uv = new Float32Array(p.count * 2);
  const v = new Vector3();
  const n = new Vector3();
  g.computeBoundingBox();
  const top = Math.max(g.boundingBox!.max.y, 0.05);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    n.fromBufferAttribute(nm, i);
    t[i] = Math.min(Math.max(tip(v), 0), 1);
    shade[i] = Math.min(Math.max(open ? open(v, n) : 0.72 + 0.28 * Math.min(Math.max(v.y / top, 0), 1) - 0.25 * Math.max(-n.y, 0), 0.25), 1);
    uv[i * 2] = v.x + v.z * 0.5;
    uv[i * 2 + 1] = v.y + v.z * 0.5;
  }
  g.setAttribute('tip', new BufferAttribute(t, 1));
  g.setAttribute('shade', new BufferAttribute(shade, 1));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  return g;
}

/** Move every point by `fn` of where it is, keeping seams together, and recompute normals. */
function displace(g: BufferGeometry, fn: (v: Vector3) => void): BufferGeometry {
  const p = g.attributes.position;
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    fn(v);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/** Make the faces of `g` point the way `out` says is outward at its first point, and recompute normals. */
function outward(g: BufferGeometry, at: number, out: Vector3): BufferGeometry {
  g.computeVertexNormals();
  const n = new Vector3().fromBufferAttribute(g.attributes.normal, at);
  if (n.dot(out) < 0) {
    const idx = g.index!.array as Uint32Array | Uint16Array;
    for (let i = 0; i < idx.length; i += 3) { const s = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = s; }
    g.computeVertexNormals();
  }
  return g;
}

/**
 * A smooth tube along `pts` with radius `rad[i]` at each, open at the root (it is buried) and
 * closed at the far end with a rounded tip, as a living branch's is. One piece, so it is
 * smooth-shaded all along.
 */
function tube(pts: Vector3[], rad: number[], sides: number, tipRings = 2): BufferGeometry {
  const pos: number[] = [];
  const index: number[] = [];
  const t = new Vector3();
  const nrm = new Vector3();
  const bin = new Vector3();
  const c = new Vector3();
  t.subVectors(pts[1], pts[0]).normalize();
  nrm.set(0, 1, 0);
  if (Math.abs(t.y) > 0.9) nrm.set(1, 0, 0);
  nrm.sub(t.clone().multiplyScalar(nrm.dot(t))).normalize();
  const ring = (at: Vector3, r: number): void => {
    bin.crossVectors(t, nrm);
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      pos.push(at.x + (nrm.x * Math.cos(a) + bin.x * Math.sin(a)) * r, at.y + (nrm.y * Math.cos(a) + bin.y * Math.sin(a)) * r, at.z + (nrm.z * Math.cos(a) + bin.z * Math.sin(a)) * r);
    }
  };
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(i - 1, 0)];
    const b = pts[Math.min(i + 1, pts.length - 1)];
    t.subVectors(b, a).normalize();
    // Carry the frame along without twisting.
    nrm.sub(c.copy(t).multiplyScalar(nrm.dot(t))).normalize();
    ring(pts[i], rad[i]);
  }
  const end = pts[pts.length - 1];
  const re = rad[rad.length - 1];
  for (let j = 1; j <= tipRings; j++) {
    const phi = (j / (tipRings + 1)) * Math.PI / 2;
    ring(c.copy(end).addScaledVector(t, re * Math.sin(phi) * 1.1), re * Math.cos(phi));
  }
  const rings = pts.length + tipRings;
  for (let a = 0; a < rings - 1; a++) {
    for (let k = 0; k < sides; k++) {
      const k1 = (k + 1) % sides;
      const p0 = a * sides + k;
      const p1 = a * sides + k1;
      const q0 = (a + 1) * sides + k;
      const q1 = (a + 1) * sides + k1;
      index.push(p0, q0, p1, p1, q0, q1);
    }
  }
  const apex = pos.length / 3;
  pos.push(end.x + t.x * re * 1.1, end.y + t.y * re * 1.1, end.z + t.z * re * 1.1);
  const last = (rings - 1) * sides;
  for (let k = 0; k < sides; k++) index.push(last + k, apex, last + ((k + 1) % sides));
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(index);
  // Outward is away from the axis at the root.
  return outward(g, 0, new Vector3(pos[0] - pts[0].x, pos[1] - pts[0].y, pos[2] - pts[0].z));
}

/**
 * A plate seen from above as a lobed outline (`outline(a)` metres at angle a): thickest in the
 * middle, thinning to a rounded rim, its edge raised by `dish` (a cup) or let down (negative).
 * One closed, smooth piece. `grow` holds, for the shader, the angle round it and how far out (0..1).
 */
function plate(outline: (a: number) => number, thick: number, dish: number, segs: number, rings: number, fold?: (a: number, f: number) => number): BufferGeometry {
  const profile: [number, number][] = [];
  for (let j = 0; j <= rings; j++) { const f = j / rings; profile.push([f, thick * 0.5 * (1 - f * f * f) + thick * 0.12 + dish * f * f]); }
  profile.push([1.03, dish]);
  for (let j = rings; j >= 0; j--) { const f = j / rings; profile.push([f, -thick * 0.5 * (1 - f * f * f) - thick * 0.12 + dish * f * f]); }
  const pos: number[] = [];
  const grow: number[] = [];
  for (const [f, y] of profile) {
    for (let k = 0; k < segs; k++) {
      const a = (k / segs) * Math.PI * 2;
      const rr = outline(a) * f;
      pos.push(Math.cos(a) * rr, y + (fold ? fold(a, Math.min(f, 1)) : 0), Math.sin(a) * rr);
      grow.push(a, Math.min(f, 1));
    }
  }
  const index: number[] = [];
  for (let p = 0; p < profile.length - 1; p++) {
    for (let k = 0; k < segs; k++) {
      const k1 = (k + 1) % segs;
      index.push(p * segs + k, (p + 1) * segs + k, p * segs + k1, p * segs + k1, (p + 1) * segs + k, (p + 1) * segs + k1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('grow', new BufferAttribute(new Float32Array(grow), 2));
  g.setIndex(index);
  // Outward is up on the top face, halfway out.
  return outward(g, Math.floor(rings / 2) * segs, new Vector3(0, 1, 0));
}

const merge = (parts: BufferGeometry[]): BufferGeometry => {
  for (const p of parts) {
    if (p.attributes.uv) p.deleteAttribute('uv');
    if (!p.index) throw new Error('coral part without index');
    if (!p.attributes.normal) p.computeVertexNormals();
    // Only plates know which way they grow; everything else says nothing.
    if (!p.attributes.grow) p.setAttribute('grow', new BufferAttribute(new Float32Array(p.attributes.position.count * 2), 2));
  }
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return g;
};

/** A lobed outline: a radius and a few waves round it, some sharp notches where it has broken. */
const lobes = (radius: number, r: () => number, sharp = 1): ((a: number) => number) => {
  const ph = Array.from({ length: 5 }, () => r() * Math.PI * 2);
  return (a) => radius * (1 + 0.11 * Math.sin(3 * a + ph[0]) + 0.07 * Math.sin(5 * a + ph[1]) + 0.04 * sharp * Math.sin(9 * a + ph[2]) + 0.025 * sharp * Math.sin(17 * a + ph[3]) + 0.015 * sharp * Math.sin(29 * a + ph[4]));
};

/** How finely a coral is made: `near` is the one swum over; `far` is the same coral in a quarter of the triangles or fewer (40 to 200), for beyond a dozen metres. */
export type CoralDetail = 'near' | 'far';

/**
 * One coral of each shape, about a metre across, standing on y = 0. The far version is built
 * from the same random numbers in the same order, so it is the same coral: the same tiers at
 * the same heights, the same branches leaning the same way.
 */
export function coralShape(k: CoralShape, r: () => number, detail: CoralDetail = 'near'): BufferGeometry {
  const near = detail === 'near';
  const lump = (f: number, a: number, seed: number) => (v: Vector3): void => {
    const n = Math.sin(v.x * f + seed) * Math.sin(v.z * f * 1.13 + seed * 2) * Math.sin(v.y * f * 0.9 + seed * 3);
    v.multiplyScalar(1 + n * a);
  };
  const v3 = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);
  switch (k) {
    case 'brain': {
      const g = near ? new SphereGeometry(0.5, 22, 7, 0, Math.PI * 2, 0, Math.PI / 2) : new SphereGeometry(0.5, 9, 3, 0, Math.PI * 2, 0, Math.PI / 2);
      g.deleteAttribute('uv');
      g.scale(1, 0.62, 1);
      const seed = r() * 9;
      displace(g, lump(7, 0.07, seed));
      if (near) displace(g, lump(15, 0.025, seed + 2));
      return finish(merge([g]), (v) => (v.y / 0.31) * 0.5, (v) => 0.7 + 0.3 * Math.min(v.y / 0.12, 1));
    }
    case 'boulder': {
      // Porites: several rounded lobes grown together, each knobbed where it has grown unevenly.
      const parts: BufferGeometry[] = [];
      const n = 3 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + r();
        const rad = i === 0 ? 0 : 0.16 + r() * 0.12;
        const s = i === 0 ? 0.42 : 0.24 + r() * 0.12;
        const g = near ? new SphereGeometry(s, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.62) : new SphereGeometry(s, 6, 2, 0, Math.PI * 2, 0, Math.PI * 0.62);
        g.deleteAttribute('uv');
        g.scale(1, 0.9 + r() * 0.3, 1);
        g.translate(Math.cos(a) * rad, -0.1 + (i === 0 ? 0 : r() * 0.08), Math.sin(a) * rad);
        const seed = r() * 9;
        displace(g, lump(5, 0.08, seed));
        if (near) displace(g, lump(13, 0.035, seed + 4));
        parts.push(g);
      }
      return finish(merge(parts), (v) => (v.y / 0.4) * 0.3);
    }
    case 'table': {
      // Acropora table: a stout foot set off-centre, and two to four thin plates in tiers at
      // different heights, each longer one way than the other, lobed and scalloped at its rim
      // and turned up a little: a stack of shelves, never one round cap on a stalk.
      const lean = r() * Math.PI * 2;
      const fx = Math.cos(lean) * 0.1;
      const fz = Math.sin(lean) * 0.1;
      const sides = near ? 7 : 4;
      const parts: BufferGeometry[] = [tube([v3(fx, -0.05, fz), v3(fx * 0.7, 0.1, fz * 0.7), v3(fx * 0.3, 0.24, fz * 0.3)], [0.12, 0.085, 0.1], sides, near ? 1 : 0)];
      const tiers = [{ y: 0.29, rad: 0.5, a: lean + Math.PI, off: 0.08, squash: 0.74 + r() * 0.2 }];
      const more = 1 + Math.floor(r() * 2.6);
      for (let i = 0; i < more; i++) {
        // Higher shelves are smaller and step out to one side; one in three is a low shelf under the main one.
        const low = r() < 0.34;
        tiers.push({ y: low ? 0.15 + r() * 0.04 : 0.37 + i * 0.07 + r() * 0.03, rad: low ? 0.24 + r() * 0.08 : 0.34 - i * 0.07 + r() * 0.06, a: lean + (i + 1) * 2.2 + r(), off: low ? 0.3 : 0.14 + r() * 0.12, squash: 0.7 + r() * 0.25 });
      }
      for (const t of tiers) {
        const edge = lobes(t.rad, r, 1.6);
        const ph = r() * Math.PI * 2;
        const turn = r() * Math.PI;
        const outline = (a: number): number => edge(a) * (1 + 0.045 * Math.sin(7 * a + ph) + 0.03 * Math.sin(11 * a + ph * 2)) * (t.squash + (1 - t.squash) * Math.cos(a - turn) ** 2);
        const g = plate(outline, 0.034, 0.045, near ? 30 : 8, near ? 2 : 1);
        const x = Math.cos(t.a) * t.off;
        const z = Math.sin(t.a) * t.off;
        g.translate(x, t.y, z);
        parts.push(g);
        // A strut from the foot up under every shelf but the first, which sits on the foot itself.
        if (t !== tiers[0]) parts.push(tube([v3(fx * 0.4, Math.min(0.14, t.y - 0.06), fz * 0.4), v3(x * 0.85, t.y - 0.015, z * 0.85)], [0.05, 0.04], near ? 6 : 3, near ? 1 : 0));
      }
      return finish(merge(parts), (v) => Math.min((Math.hypot(v.x, v.z) - 0.3) / 0.22, 1),
        (v, n) => (n.y < -0.3 ? 0.4 : 1) * (0.6 + 0.4 * Math.min(Math.max(v.y / 0.3, 0), 1)));
    }
    case 'staghorn': {
      // Branching Acropora: a thicket of curving branches that fork and end in round pale tips.
      const parts: BufferGeometry[] = [];
      const n = 11 + Math.floor(r() * 5);
      const sides = near ? 5 : 3;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + r() * 0.6;
        const lean = 0.2 + r() * 0.75;
        const len = 0.4 + r() * 0.32;
        const dir = v3(Math.cos(a) * Math.sin(lean), Math.cos(lean), Math.sin(a) * Math.sin(lean));
        const pts = [v3(Math.cos(a) * 0.06, -0.04, Math.sin(a) * 0.06)];
        for (let s = 1; s <= 3; s++) {
          // Each step turns a little up toward the light.
          dir.lerp(v3(0, 1, 0), 0.07).add(v3((r() - 0.5) * 0.42, (r() - 0.5) * 0.1, (r() - 0.5) * 0.42)).normalize();
          pts.push(pts[s - 1].clone().addScaledVector(dir, len / 3));
        }
        parts.push(near ? tube(pts, [0.036, 0.031, 0.025, 0.019], sides, 1) : tube([pts[0], pts[2], pts[3]], [0.036, 0.025, 0.019], sides, 0));
        const forks = 1 + Math.floor(r() * 2);
        for (let f = 0; f < forks; f++) {
          const at = 1 + Math.floor(r() * 2);
          const fork = dir.clone().add(v3((r() - 0.5) * 1.7, 0.2, (r() - 0.5) * 1.7)).normalize();
          const p0 = pts[at].clone();
          const l2 = 0.15 + r() * 0.17;
          const p1 = p0.clone().addScaledVector(fork, l2 * 0.5);
          fork.lerp(v3(0, 1, 0), 0.3).normalize();
          // Far off the side branches are too thin to see one by one.
          if (near) parts.push(tube([p0, p1, p1.clone().addScaledVector(fork, l2 * 0.5)], [0.024, 0.02, 0.016], 5, 1));
        }
      }
      return finish(merge(parts), (v) => (v.y - 0.3) / 0.3, (v) => 0.45 + 0.55 * Math.min(Math.max(v.y / 0.55, 0), 1));
    }
    case 'finger': {
      // Stylophora: a rounded bush of short branches that spread from one root, each thickening
      // to a blunt club and forking in two near its end. Far off it is the bush's own dome.
      const n = 17 + Math.floor(r() * 7);
      const seed = r() * 9;
      if (!near) {
        const g = new SphereGeometry(0.24, 8, 3, 0, Math.PI * 2, 0, Math.PI * 0.55);
        g.deleteAttribute('uv');
        g.scale(1, 0.9, 1);
        displace(g, lump(17, 0.12, seed));
        return finish(merge([g]), () => 0.5, (v) => 0.55 + 0.4 * Math.min(Math.max(v.y / 0.26, 0), 1));
      }
      const parts: BufferGeometry[] = [];
      for (let i = 0; i < n; i++) {
        // Spread evenly over the dome (a sunflower's spiral), the outer ones leaning furthest.
        const f = (i + 0.5) / n;
        const lean = Math.acos(1 - f * 0.86) + (r() - 0.5) * 0.12;
        const a = i * 2.39996 + r() * 0.4;
        const dir = v3(Math.cos(a) * Math.sin(lean), Math.cos(lean), Math.sin(a) * Math.sin(lean));
        const len = 0.2 + r() * 0.07 - f * 0.04;
        const w = 0.019 + r() * 0.005;
        const root = v3(dir.x * 0.03, -0.04, dir.z * 0.03);
        const mid = root.clone().addScaledVector(dir, len * 0.62);
        parts.push(tube([root, root.clone().addScaledVector(dir, len * 0.3), mid], [w * 1.15, w, w * 1.1], 5, 0));
        // The fork: two blunt lobes spreading across the branch.
        const across = v3(-dir.z, 0, dir.x).normalize().applyAxisAngle(dir, r() * Math.PI);
        for (const s of [-1, 1]) {
          const d2 = dir.clone().addScaledVector(across, s * (0.42 + r() * 0.2)).normalize();
          const l2 = len * (0.36 + r() * 0.12);
          parts.push(tube([mid.clone().addScaledVector(dir, -w * 0.5), mid.clone().addScaledVector(d2, l2)], [w * 1.05, w * 1.25], 5, 1));
        }
      }
      return finish(merge(parts), (v) => (Math.hypot(v.x, v.y, v.z) - 0.16) / 0.1, (v) => 0.42 + 0.58 * Math.min(Math.max(Math.hypot(v.x, v.y, v.z) / 0.26, 0), 1));
    }
    case 'pillar': {
      const parts: BufferGeometry[] = [];
      const n = 4 + Math.floor(r() * 4);
      for (let i = 0; i < n; i++) {
        const a = r() * Math.PI * 2;
        const rad = r() * 0.22;
        const h = 0.4 + r() * 0.5;
        const w = 0.06 + r() * 0.025;
        const root = v3(Math.cos(a) * rad, -0.04, Math.sin(a) * rad);
        const pts = [0, 0.35, 0.7, 1].map((f) => root.clone().add(v3((r() - 0.5) * 0.03, h * f, (r() - 0.5) * 0.03)));
        parts.push(near ? tube(pts, [w * 1.15, w, w * 1.05, w * 0.92], 7, 2) : tube([pts[0], pts[2], pts[3]], [w * 1.15, w * 1.05, w * 0.92], 4, 0));
      }
      return finish(merge(parts), (v) => (v.y - 0.35) / 0.45, (v) => 0.6 + 0.4 * Math.min(Math.max(v.y / 0.5, 0), 1));
    }
    case 'plate': {
      // Foliose coral: thin cupped whorls with wavy edges, stepping up and out round a centre.
      const parts: BufferGeometry[] = [];
      for (let i = 0; i < 4; i++) {
        const g = plate(lobes(0.27 - i * 0.03, r, 0.6), 0.025, 0.09, near ? 22 : 6, near ? 2 : 1, (a, f) => Math.sin(a * 5 + i * 2) * 0.03 * f * f);
        const a = (i / 4) * Math.PI * 2 + r();
        g.applyMatrix4(new Matrix4().compose(v3(Math.cos(a) * 0.13, 0.08 + i * 0.085, Math.sin(a) * 0.13), new Quaternion().setFromAxisAngle(v3(Math.sin(a), 0, -Math.cos(a)), 0.35), v3(1, 1, 1)));
        parts.push(g);
      }
      return finish(merge(parts), (v) => Math.hypot(v.x, v.z) / 0.42 - 0.25, (v, n) => (n.y < -0.3 ? 0.5 : 1) * (0.65 + 0.35 * Math.min(v.y / 0.35, 1)));
    }
    case 'fan': {
      // A gorgonian: a short stem and a flat sheet whose net of fine branches is cut in the shader.
      const stem = tube([v3(0, -0.04, 0), v3(0, 0.08, 0), v3(0, 0.14, 0)], [0.025, 0.02, 0.016], near ? 5 : 3, near ? 1 : 0);
      const sheet = near ? new PlaneGeometry(0.9, 0.78, 8, 8) : new PlaneGeometry(0.9, 0.78, 3, 3);
      sheet.deleteAttribute('uv');
      // Fan-shaped: narrow at the stem, wide and rounded at the top.
      displace(sheet, (v) => { const y = v.y + 0.39; const f = Math.min(y / 0.5, 1); v.x *= 0.15 + 0.85 * Math.sqrt(f); v.y = y + 0.1; v.z += (v.x * v.x) * 0.25; });
      return finish(merge([stem, sheet]), (v) => (v.y - 0.45) / 0.4, () => 1);
    }
    case 'leather': {
      // Sarcophyton: a pale stalk and a cap folded in deep waves at its rim.
      const stalk = tube([v3(0, -0.04, 0), v3(0, 0.12, 0), v3(0, 0.22, 0)], [0.12, 0.11, 0.1], near ? 8 : 4, 0);
      const cap = plate(lobes(0.36, r, 0.4), 0.05, 0.02, near ? 30 : 10, near ? 2 : 1, (a, f) => (Math.sin(a * 7 + 0.5) * 0.07 + Math.sin(a * 13) * 0.02) * f * f);
      cap.translate(0, 0.25, 0);
      return finish(merge([stalk, cap]), (v) => Math.hypot(v.x, v.z) / 0.36 - 0.35, (_v, n) => (n.y < -0.3 ? 0.55 : 1));
    }
  }
}

// ---------------------------------------------------------------- shared GLSL for animals

/** Simple light for the animals (sun and sky), then the water's tint. */
const ANIMAL_LIGHT = /* glsl */ `
uniform vec3 uLight, uLightColor, uZenith, uHorizon;
vec3 animalLight( vec3 albedo, vec3 n, vec3 world ) {
  float sun = max( dot( n, normalize( uLight ) ), 0.0 );
  // Under water the light comes from all round, scattered and mixed: the fill is nearly white,
  // not the blue of the sky overhead (an orange fish in blue light is a brown one).
  vec3 sky = mix( uHorizon, uZenith, 0.5 );
  sky = mix( sky, vec3( dot( sky, vec3( 0.3333 ) ) ), 0.7 ) * ( 0.55 + 0.45 * n.y );
  vec3 lit = albedo * ( sky * 1.0 + uLightColor * ( sun * 0.3 + 0.06 * step( 0.0, uLight.y ) ) );
  return waterLight( lit, albedo, world, n );
}`;

function animalMaterial(o: ReefOptions, extra: Record<string, { value: unknown }>, vertex: string, fragment: string, side = DoubleSide): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { ...o.water.tint.uniforms, uLight: AIR.uLight, uLightColor: AIR.uLightColor, uZenith: AIR.uZenith, uHorizon: AIR.uHorizon, ...extra },
    side,
    vertexShader: vertex,
    fragmentShader: `${o.water.tint.glsl}\n${ANIMAL_LIGHT}\n${fragment}`,
  });
}

// ---------------------------------------------------------------- fish

/**
 * One fish body, 80 triangles, a metre long along +x (nose at +0.5): a smooth spindle of
 * six-sided rings that swells behind the head and narrows to the tail's root, a forked tail and
 * a dorsal fin. `uv.x` runs nose to tail, `uv.y` belly to back.
 */
export function fishBody(): BufferGeometry {
  const rings = [
    { x: 0.42, h: 0.085, w: 0.04 },
    { x: 0.3, h: 0.155, w: 0.065 },
    { x: 0.12, h: 0.195, w: 0.078 },
    { x: -0.06, h: 0.17, w: 0.066 },
    { x: -0.2, h: 0.105, w: 0.04 },
    { x: -0.29, h: 0.055, w: 0.02 },
  ];
  const sides = 6;
  const pos: number[] = [0.5, 0.005, 0];
  const uv: number[] = [0, 0.55];
  const index: number[] = [];
  rings.forEach((rg) => {
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const y = Math.cos(a) * rg.h * (Math.cos(a) < 0 ? 0.85 : 1);
      pos.push(rg.x, y, Math.sin(a) * rg.w);
      uv.push(0.5 - rg.x, 0.5 + 0.5 * Math.cos(a));
    }
  });
  for (let k = 0; k < sides; k++) index.push(0, 1 + ((k + 1) % sides), 1 + k);
  for (let i = 0; i < rings.length - 1; i++) {
    const a = 1 + i * sides;
    const b = 1 + (i + 1) * sides;
    for (let k = 0; k < sides; k++) {
      const k1 = (k + 1) % sides;
      index.push(a + k, a + k1, b + k, b + k, a + k1, b + k1);
    }
  }
  // Close the tail's root.
  const end = 1 + (rings.length - 1) * sides;
  for (let k = 1; k < sides - 1; k++) index.push(end, end + k, end + k + 1);
  // Tail fin: two lobes fanning from the narrow end, and the notch between.
  const t = pos.length / 3;
  pos.push(-0.27, 0.04, 0, -0.52, 0.21, 0, -0.42, 0, 0, -0.52, -0.19, 0, -0.27, -0.04, 0);
  uv.push(0.77, 0.6, 1, 1, 0.92, 0.5, 1, 0, 0.77, 0.4);
  index.push(t, t + 1, t + 2, t + 2, t + 3, t + 4, t, t + 2, t + 4);
  // Dorsal fin, and a small anal fin.
  const d = pos.length / 3;
  pos.push(0.24, 0.16, 0, -0.06, 0.27, 0, -0.2, 0.1, 0, 0.0, -0.15, 0, -0.14, -0.17, 0, -0.2, -0.09, 0);
  uv.push(0.26, 1, 0.56, 1, 0.7, 1, 0.5, 0, 0.64, 0, 0.7, 0);
  index.push(d, d + 1, d + 2, d + 3, d + 5, d + 4);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Length of each kind of fish, metres. */
const FISH_SIZE: Record<FishKind, [number, number]> = { anthias: [0.09, 0.13], 'sergeant-major': [0.14, 0.18], parrotfish: [0.42, 0.5], clownfish: [0.09, 0.11], butterflyfish: [0.16, 0.2] };

function fish(o: ReefOptions, shoals: Shoal[], r: () => number): { mesh: Mesh; update(now: number, swimmer: Vector3 | null, q: Quality): void } {
  const body = o.own.add(fishBody());
  const g = o.own.add(new InstancedBufferGeometry());
  g.index = body.index;
  g.setAttribute('position', body.attributes.position);
  g.setAttribute('normal', body.attributes.normal);
  g.setAttribute('uv', body.attributes.uv);
  const total = shoals.reduce((n, s) => n + s.count, 0);
  const info = new Float32Array(total * 4);
  const jitter = new Float32Array(total * 4);
  let i = 0;
  // Fish are interleaved across shoals so that drawing half of them ("Fast") halves every shoal.
  const slots: { s: number; k: number }[] = [];
  shoals.forEach((s, si) => { for (let k = 0; k < s.count; k++) slots.push({ s: si, k }); });
  slots.sort((a, b) => a.k / shoals[a.s].count - b.k / shoals[b.s].count);
  for (const { s: si } of slots) {
    const s = shoals[si];
    const [a, b] = FISH_SIZE[s.kind];
    // A few anthias are males: magenta instead of orange.
    const male = s.kind === 'anthias' && r() < 0.2 ? 1 : 0;
    info.set([si, r() * Math.PI * 2, a + r() * (b - a), FISH_CODE[s.kind] + male * 0.5], i * 4);
    jitter.set([r() * 2 - 1, r() * 2 - 1, r() * 2 - 1, r()], i * 4);
    i++;
  }
  g.setAttribute('fish', new InstancedBufferAttribute(info, 4));
  g.setAttribute('jitter', new InstancedBufferAttribute(jitter, 4));
  g.instanceCount = total;
  const centres = Array.from({ length: 12 }, () => new Vector4(0, -100, 0, 1));
  const grown = new Array<number>(12).fill(1);
  const material = o.own.add(animalMaterial(o, { uCentres: { value: centres }, uGrown: { value: grown }, uFlee: { value: new Vector4(0, -100, 0, 0) } }, /* glsl */ `
    attribute vec4 fish;
    attribute vec4 jitter;
    uniform vec4 uCentres[12];
    uniform float uGrown[12];
    uniform float uWDim;
    uniform vec4 uFlee;
    uniform float uWTime;
    varying vec2 vUv;
    varying vec3 vWorld;
    varying vec3 vNormal;
    varying float vKind;
    varying float vSeed;
    vec3 swim( vec4 c, float t ) {
      // Each fish on its own tilted loop round the shoal's centre, wandering in and out.
      float ra = c.w * ( 0.35 + 0.65 * abs( jitter.x ) );
      float rb = c.w * ( 0.35 + 0.65 * abs( jitter.z ) );
      return c.xyz + vec3( cos( t ) * ra, sin( t * 1.3 + jitter.y * 3.0 ) * c.w * 0.32 + jitter.y * c.w * 0.25, sin( t ) * rb * sign( jitter.x + 0.001 ) );
    }
    void main() {
      vec4 c = uCentres[ int( fish.x ) ];
      // A shoal that has just come to a new head comes up out of it: small and close at first.
      float grown = uGrown[ int( fish.x ) ];
      // By night the day's fish are in the coral: none are drawn.
      float out_ = smoothstep( jitter.w * 0.6, jitter.w * 0.6 + 0.4, grown ) * smoothstep( 0.4, 0.7, uWDim );
      c.w *= 0.2 + 0.8 * grown;
      c.y -= 0.35 * ( 1.0 - grown );
      float speed = ( 0.28 + 0.2 * jitter.w ) / max( c.w, 0.2 );
      float t = uWTime * speed + fish.y;
      vec3 p = swim( c, t );
      vec3 ahead = swim( c, t + 0.06 ) - p;
      // Keep 1.2 m from the swimmer.
      vec3 away = p - uFlee.xyz;
      float d = length( away );
      if ( uFlee.w > 0.5 && d < 1.4 ) p += away / max( d, 0.01 ) * ( 1.4 - d );
      vec3 fwd = normalize( ahead + vec3( 1e-4, 0.0, 0.0 ) );
      vec3 side = normalize( cross( vec3( 0.0, 1.0, 0.0 ), fwd ) );
      vec3 up = cross( fwd, side );
      vec3 local = position;
      // Body depth by kind: butterflyfish are discs, parrotfish heavy, anthias slender.
      float kind = floor( fish.w + 0.01 );
      local.y *= kind > 3.5 ? 1.85 : kind > 1.5 && kind < 2.5 ? 1.2 : kind > 0.5 && kind < 1.5 ? 1.25 : 1.0;
      // The tail beats: the back half swings side to side, quicker for small fish.
      float beat = sin( uWTime * ( 9.0 + jitter.w * 4.0 ) / ( 0.5 + fish.z * 3.0 ) + fish.y * 5.0 );
      local.z += beat * 0.13 * pow( clamp( 0.3 - position.x, 0.0, 1.0 ), 1.4 );
      local *= fish.z * out_;
      vec3 world = p + fwd * local.x + up * local.y + side * local.z;
      vNormal = normalize( fwd * normal.x + up * normal.y + side * normal.z );
      vUv = uv;
      vKind = fish.w;
      vSeed = jitter.w;
      vWorld = world;
      gl_Position = projectionMatrix * viewMatrix * vec4( world, 1.0 );
    }`, /* glsl */ `
    varying vec2 vUv;
    varying vec3 vWorld;
    varying vec3 vNormal;
    varying float vKind;
    varying float vSeed;
    void main() {
      vec3 n = normalize( vNormal );
      if ( !gl_FrontFacing ) n = -n;
      float u = vUv.x;
      float back = vUv.y;
      vec3 c;
      if ( vKind < 0.25 ) {
        // Anthias, female: vivid orange with a pink flush, a violet line under the eye.
        c = mix( vec3( 1.0, 0.3, 0.06 ), vec3( 1.0, 0.36, 0.34 ), 1.0 - back ) * ( 0.95 + 0.25 * vSeed );
        c = mix( c, vec3( 0.55, 0.12, 0.6 ), smoothstep( 0.03, 0.0, abs( back - 0.45 ) ) * step( u, 0.25 ) * 0.7 );
      } else if ( vKind < 0.75 ) {
        // Anthias, male: magenta-pink with an orange flush and a red patch on the pectoral fin.
        c = mix( vec3( 0.95, 0.12, 0.5 ), vec3( 1.0, 0.3, 0.3 ), 0.35 * ( 1.0 - back ) );
      } else if ( vKind < 1.5 ) {
        // Sergeant major: silver-white, yellow along the back, five black bars.
        c = mix( vec3( 0.78, 0.82, 0.8 ), vec3( 0.85, 0.75, 0.25 ), smoothstep( 0.6, 0.9, back ) );
        float bars = step( 0.55, fract( u * 5.2 + 0.15 ) ) * step( u, 0.82 ) * step( 0.12, u );
        c = mix( c, vec3( 0.03, 0.03, 0.04 ), bars * 0.85 );
      } else if ( vKind < 2.5 ) {
        // Parrotfish: blue-green, pink edges on the scales and fins.
        c = mix( vec3( 0.08, 0.5, 0.45 ), vec3( 0.12, 0.38, 0.55 ), back );
        c = mix( c, vec3( 0.75, 0.42, 0.5 ), smoothstep( 0.85, 1.0, u ) * 0.6 );
      } else if ( vKind < 3.5 ) {
        // Red Sea clownfish: orange-yellow, two white bands edged in black.
        c = vec3( 0.95, 0.45, 0.05 );
        float b1 = abs( u - 0.3 );
        float b2 = abs( u - 0.62 );
        float band = min( b1, b2 );
        c = mix( c, vec3( 0.02 ), smoothstep( 0.085, 0.07, band ) );
        c = mix( c, vec3( 0.95 ), smoothstep( 0.06, 0.045, band ) );
      } else {
        // Masked butterflyfish: golden yellow, fine orange bars, a blue-grey mask round the eye.
        c = vec3( 1.0, 0.68, 0.03 );
        c = mix( c, vec3( 0.95, 0.35, 0.02 ), smoothstep( 0.4, 0.5, abs( fract( u * 11.0 ) - 0.5 ) * 2.0 ) * 0.5 * step( 0.2, u ) * step( u, 0.8 ) );
        c = mix( c, vec3( 0.18, 0.3, 0.42 ), smoothstep( 0.1, 0.06, length( vec2( u - 0.14, ( back - 0.6 ) * 0.6 ) ) ) );
      }
      vec3 lit = animalLight( c, n, vWorld );
      // Scales flash as a fish turns its flank to the light.
      vec3 view = normalize( cameraPosition - vWorld );
      float flash = pow( max( dot( reflect( -view, n ), normalize( uLight ) ), 0.0 ), 12.0 );
      lit += uLightColor * c * flash * 0.08 * exp( -0.15 * length( cameraPosition - vWorld ) );
      gl_FragColor = vec4( lit, 1.0 );
    }`));
  const mesh = new Mesh(g, material);
  mesh.name = 'reef fish';
  mesh.frustumCulled = false;
  const flee = material.uniforms.uFlee.value as Vector4;
  return {
    mesh,
    update: (_now, swimmer, q) => {
      shoals.forEach((s, k) => { centres[k].set(s.at.x, s.at.y, s.at.z, s.spread); grown[k] = s.grown; });
      if (swimmer) flee.set(swimmer.x, swimmer.y - 0.25, swimmer.z, 1); else flee.w = 0;
      g.instanceCount = q === 'low' ? Math.ceil(total / 2) : total;
    },
  };
}

// ---------------------------------------------------------------- clams

function clamField(o: ReefOptions, at: Vector3[], r: () => number): { mesh: Mesh; set(open: Float32Array): void } {
  // Two fluted half-shells along a long axis (z), hinged at the bottom, and the mantle between them.
  const parts: BufferGeometry[] = [];
  const half = (side: number): BufferGeometry => {
    const g = new SphereGeometry(0.5, 14, 6, side > 0 ? 0 : Math.PI, Math.PI, 0, Math.PI);
    g.deleteAttribute('uv');
    g.scale(0.32, 0.36, 0.5);
    displace(g, (v) => { const k = Math.sin(Math.atan2(v.y, v.z) * 5) * 0.025; v.x *= 1 + k * 4; v.y += Math.abs(v.x) * 0.1; });
    const part = new Float32Array(g.attributes.position.count).fill(side > 0 ? 1 : -1);
    g.setAttribute('part', new BufferAttribute(part, 1));
    return g;
  };
  parts.push(half(1), half(-1));
  const mantle = new PlaneGeometry(0.2, 0.46, 2, 8).rotateX(-Math.PI / 2);
  mantle.deleteAttribute('uv');
  mantle.translate(0, 0.12, 0);
  mantle.setAttribute('part', new BufferAttribute(new Float32Array(mantle.attributes.position.count), 1));
  parts.push(mantle);
  const shape = o.own.add(mergeGeometries(parts, false)!);
  for (const p of parts) p.dispose();
  const g = o.own.add(new InstancedBufferGeometry());
  g.index = shape.index;
  for (const k of ['position', 'normal', 'part']) g.setAttribute(k, shape.attributes[k]);
  const place = new Float32Array(Math.max(at.length, 1) * 4);
  const tone = new Float32Array(Math.max(at.length, 1) * 3);
  const mantles = [0x2a6fb0, 0x2f8f8a, 0x5a6a3a, 0x3a5aa0, 0x6a5a8a];
  at.forEach((p, i) => {
    place.set([p.x, p.y - 0.06, p.z, r() * Math.PI * 2], i * 4);
    const c = new Color(mantles[Math.floor(r() * mantles.length)]);
    tone.set([c.r, c.g, c.b], i * 3);
  });
  const open = new Float32Array(Math.max(at.length, 1)).fill(1);
  const openAttr = new InstancedBufferAttribute(open, 1);
  g.setAttribute('place', new InstancedBufferAttribute(place, 4));
  g.setAttribute('tone', new InstancedBufferAttribute(tone, 3));
  g.setAttribute('open', openAttr);
  g.instanceCount = at.length;
  const size = 0.55;
  const material = o.own.add(animalMaterial(o, {}, /* glsl */ `
    attribute vec4 place;
    attribute vec3 tone;
    attribute float open;
    attribute float part;
    varying vec3 vWorld;
    varying vec3 vNormal;
    varying vec3 vTone;
    varying float vPart;
    varying vec2 vAt;
    void main() {
      vec3 p = position * ${size.toFixed(2)};
      vec3 n = normal;
      // The shells turn out about the hinge as the clam opens; the mantle swells between them.
      float a = part * ( 0.08 + 0.32 * open );
      float c = cos( a ), s = sin( a );
      if ( abs( part ) > 0.5 ) { p.xy = vec2( c * p.x - s * p.y, s * p.x + c * p.y ); n.xy = vec2( c * n.x - s * n.y, s * n.x + c * n.y ); }
      else { p.x *= open; p.y *= mix( 0.3, 1.0, open ); }
      float yc = cos( place.w ), ys = sin( place.w );
      p.xz = vec2( yc * p.x - ys * p.z, ys * p.x + yc * p.z );
      n.xz = vec2( yc * n.x - ys * n.z, ys * n.x + yc * n.z );
      vec3 world = place.xyz + p;
      vWorld = world;
      vNormal = n;
      vTone = tone;
      vPart = part;
      vAt = position.xz;
      gl_Position = projectionMatrix * viewMatrix * vec4( world, 1.0 );
    }`, /* glsl */ `
    varying vec3 vWorld;
    varying vec3 vNormal;
    varying vec3 vTone;
    varying float vPart;
    varying vec2 vAt;
    void main() {
      vec3 n = normalize( vNormal );
      if ( !gl_FrontFacing ) n = -n;
      vec3 c;
      if ( abs( vPart ) > 0.5 ) {
        // Shell: grey-white, crusted, with ridges.
        c = vec3( 0.72, 0.7, 0.62 ) * ( 0.8 + 0.2 * noiseW( vWorld.xz * 30.0 ) );
      } else {
        // Mantle: its own colour, mottled, with bright iridescent spots.
        float m = noiseW( vAt * 40.0 );
        c = vTone * ( 0.7 + 0.6 * m ) + vec3( 0.1, 0.35, 0.6 ) * smoothstep( 0.75, 0.9, noiseW( vAt * 90.0 ) );
      }
      gl_FragColor = vec4( animalLight( c, n, vWorld ), 1.0 );
    }`));
  const mesh = new Mesh(g, material);
  mesh.name = 'giant clams';
  mesh.frustumCulled = false;
  return { mesh, set: (o2) => { open.set(o2.subarray(0, open.length)); openAttr.needsUpdate = true; } };
}

// ---------------------------------------------------------------- anemone

function anemone(o: ReefOptions, at: Vector3): Mesh {
  const r = random(o.seed + 99);
  const parts: BufferGeometry[] = [];
  const tag = (g: BufferGeometry, sway: (p: Vector3) => number, phase: number): BufferGeometry => {
    const p = g.attributes.position;
    const v = new Vector3();
    const sw = new Float32Array(p.count);
    for (let k = 0; k < p.count; k++) sw[k] = sway(v.fromBufferAttribute(p, k));
    g.setAttribute('sway', new BufferAttribute(sw, 1));
    g.setAttribute('phase', new BufferAttribute(new Float32Array(p.count).fill(phase), 1));
    return g;
  };
  // The column and oral disc, mostly hidden under the tentacles.
  const disc = new CylinderGeometry(0.17, 0.14, 0.1, 16, 1);
  disc.deleteAttribute('uv');
  disc.translate(0, 0.01, 0);
  parts.push(tag(disc, () => 0, 0));
  // A dense mop of soft tentacles, each curving up and out and swollen at its tip (a bubble-tip
  // anemone, the Red Sea clownfish's host); longest round the middle, lying outward at the rim.
  for (let i = 0; i < 360; i++) {
    const a = r() * Math.PI * 2;
    const rad = Math.sqrt(r()) * 0.17;
    const len = 0.08 + r() * 0.07;
    // Each leans its own way, mostly outward, more so toward the rim.
    const b = a + (r() - 0.5) * 1.6;
    const out = new Vector3(Math.cos(b), 0, Math.sin(b));
    const lean = 0.2 + rad * 5 + r() * 0.5;
    const root = new Vector3(Math.cos(a) * rad, 0.05, Math.sin(a) * rad);
    const dir = out.clone().multiplyScalar(Math.sin(lean)).setY(Math.cos(lean));
    const mid = root.clone().addScaledVector(dir, len * 0.5);
    dir.lerp(out, 0.3 + r() * 0.3).setY(dir.y - 0.15 - r() * 0.3).normalize();
    const end = mid.clone().addScaledVector(dir, len * 0.5);
    const w = 0.0055 + r() * 0.002;
    const t = tube([root, mid, end], [w, w * 1.05, w * 1.45], 5, 1);
    parts.push(tag(t, (p) => Math.min(p.distanceTo(root) / len, 1.2), r() * 6.28));
  }
  const g = o.own.add(mergeGeometries(parts, false)!);
  for (const p of parts) p.dispose();
  const material = o.own.add(animalMaterial(o, { uAt: { value: at } }, /* glsl */ `
    attribute float sway;
    attribute float phase;
    uniform vec3 uAt;
    uniform float uWTime;
    varying vec3 vWorld;
    varying vec3 vNormal;
    varying float vSway;
    void main() {
      vec3 p = position;
      // The surge leans the whole mop one way and back; each tentacle also curls on its own.
      float k = sway * sway;
      vec2 surge = vec2( sin( uWTime * 0.9 ), sin( uWTime * 0.9 + 0.8 ) * 0.4 ) * 0.035;
      vec2 own = vec2( sin( uWTime * 1.7 + phase ), cos( uWTime * 1.3 + phase * 1.3 ) ) * 0.018;
      p.xz += ( surge + own ) * k;
      p.y -= length( surge + own ) * k * 0.4;
      vSway = sway;
      vNormal = normal;
      vWorld = uAt + p;
      gl_Position = projectionMatrix * viewMatrix * vec4( vWorld, 1.0 );
    }`, /* glsl */ `
    varying vec3 vWorld;
    varying vec3 vNormal;
    varying float vSway;
    void main() {
      vec3 n = normalize( vNormal );
      if ( !gl_FrontFacing ) n = -n;
      // A purple-red column; tentacles tan-green, a pale ring below the swollen tip, the tip rosy.
      vec3 c = vSway < 0.01 ? vec3( 0.42, 0.06, 0.16 ) : mix( vec3( 0.32, 0.3, 0.12 ), vec3( 0.62, 0.5, 0.26 ), clamp( vSway * 1.2, 0.0, 1.0 ) );
      c = mix( c, vec3( 0.9, 0.85, 0.7 ), smoothstep( 0.68, 0.78, vSway ) * smoothstep( 0.92, 0.82, vSway ) );
      c = mix( c, vec3( 0.75, 0.34, 0.32 ), smoothstep( 0.86, 1.0, vSway ) );
      gl_FragColor = vec4( animalLight( c, n, vWorld ), 1.0 );
    }`));
  const mesh = new Mesh(g, material);
  mesh.name = 'anemone';
  mesh.frustumCulled = false;
  return mesh;
}

// ---------------------------------------------------------------- ray

function ray(o: ReefOptions, at: Vector3, yaw: number): Mesh {
  // A round disc of rings and spokes, and a tail.
  const rings = 6;
  const spokes = 18;
  const pos: number[] = [0, 0.03, 0];
  const index: number[] = [];
  for (let i = 1; i <= rings; i++) {
    for (let k = 0; k < spokes; k++) {
      const a = (k / spokes) * Math.PI * 2;
      const rad = i / rings;
      pos.push(Math.cos(a) * rad * 0.3, 0.03 * (1 - rad * rad), Math.sin(a) * rad * 0.24);
    }
  }
  for (let k = 0; k < spokes; k++) index.push(0, 1 + ((k + 1) % spokes), 1 + k);
  for (let i = 1; i < rings; i++) {
    for (let k = 0; k < spokes; k++) {
      const a = 1 + (i - 1) * spokes + k;
      const b = 1 + (i - 1) * spokes + ((k + 1) % spokes);
      index.push(a, b, a + spokes, a + spokes, b, b + spokes);
    }
  }
  const t = pos.length / 3;
  pos.push(-0.28, 0.01, 0.025, -0.28, 0.01, -0.025, -0.62, 0.005, 0);
  index.push(t, t + 2, t + 1);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  o.own.add(g);
  const material = o.own.add(animalMaterial(o, { uAt: { value: at }, uYaw: { value: yaw } }, /* glsl */ `
    uniform vec3 uAt;
    uniform float uYaw, uWTime;
    varying vec3 vWorld;
    varying vec3 vNormal;
    varying vec2 vLocal;
    void main() {
      vec3 p = position;
      // The wing edges ripple slowly, as a resting ray's do.
      float edge = smoothstep( 0.12, 0.24, abs( p.z ) );
      p.y += sin( uWTime * 2.2 - p.x * 14.0 ) * 0.012 * edge;
      vLocal = p.xz;
      float c = cos( uYaw ), s = sin( uYaw );
      p.xz = vec2( c * p.x - s * p.z, s * p.x + c * p.z );
      vNormal = normal;
      vWorld = uAt + p;
      gl_Position = projectionMatrix * viewMatrix * vec4( vWorld, 1.0 );
    }`, /* glsl */ `
    varying vec3 vWorld;
    varying vec3 vNormal;
    varying vec2 vLocal;
    void main() {
      vec3 n = normalize( vNormal );
      // Sandy olive, with bright blue spots and two blue stripes down the tail.
      vec3 c = vec3( 0.4, 0.3, 0.15 ) * ( 0.85 + 0.3 * noiseW( vLocal * 30.0 ) );
      vec2 cell = floor( vLocal * 26.0 );
      vec2 f = fract( vLocal * 26.0 ) - 0.5 + ( vec2( hashW( cell ), hashW( cell + 3.1 ) ) - 0.5 ) * 0.5;
      float spot = smoothstep( 0.28, 0.18, length( f ) ) * step( 0.45, hashW( cell + 7.7 ) );
      c = mix( c, vec3( 0.1, 0.45, 0.95 ), spot );
      if ( vLocal.x < -0.28 ) c = mix( vec3( 0.36, 0.3, 0.18 ), vec3( 0.1, 0.4, 0.9 ), step( 0.008, abs( vLocal.y ) ) * 0.7 );
      gl_FragColor = vec4( animalLight( c, n, vWorld ), 1.0 );
    }`));
  const mesh = new Mesh(g, material);
  mesh.name = 'blue-spotted ray';
  mesh.frustumCulled = false;
  return mesh;
}

// ---------------------------------------------------------------- turtle

function turtle(o: ReefOptions): { mesh: Mesh; at: Vector3; update(now: number): void } {
  const parts: BufferGeometry[] = [];
  const tag = (g: BufferGeometry, part: number): BufferGeometry => {
    g.deleteAttribute('uv');
    g.setAttribute('part', new BufferAttribute(new Float32Array(g.attributes.position.count).fill(part), 1));
    return g;
  };
  // Shell: a domed oval, pointed at the back. Plastron below.
  const shell = new SphereGeometry(0.5, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  shell.scale(0.42, 0.18, 0.55);
  displace(shell, (v) => { if (v.z < 0) v.x *= 1 + v.z * 0.6; });
  parts.push(tag(shell, 0));
  const belly = new SphereGeometry(0.5, 12, 4, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
  belly.scale(0.38, 0.06, 0.5);
  parts.push(tag(belly, 0.5));
  const head = new SphereGeometry(0.07, 8, 6);
  head.scale(1, 0.85, 1.4);
  head.translate(0, 0.02, 0.32);
  parts.push(tag(head, 1));
  // Flippers: thin tapered paddles, the front ones long and swept back. Part 2 / 3 left / right
  // front, 4 / 5 back. Each is made with its root at the shoulder (x = 0) and placed there.
  const flipper = (len: number, wide: number, side: number, z: number, part: number, sweep: number): BufferGeometry => {
    const g = new SphereGeometry(0.5, 12, 6);
    g.scale(len, 0.035, wide);
    g.translate(len / 2, 0, 0);
    displace(g, (v) => {
      const f = Math.min(Math.max(v.x / len, 0), 1);
      // Narrow at the root and to a point at the tip, the trailing edge swept back, a little droop.
      v.z = v.z * (0.55 + 1.1 * f * (1 - f) * 1.6) * (1 - 0.65 * f * f) - f * f * sweep;
      v.y -= f * 0.025;
    });
    if (side < 0) g.scale(-1, 1, 1);
    g.translate(side * 0.15, -0.01, z);
    return tag(g, part);
  };
  parts.push(flipper(0.4, 0.13, -1, 0.13, 2, 0.14), flipper(0.4, 0.13, 1, 0.13, 3, 0.14), flipper(0.15, 0.09, -1, -0.2, 4, 0.04), flipper(0.15, 0.09, 1, -0.2, 5, 0.04));
  for (const p of parts) if (!p.index) p.setIndex(Array.from({ length: p.attributes.position.count }, (_, i) => i));
  for (const p of parts) if (p.attributes.normal === undefined) p.computeVertexNormals();
  const g = o.own.add(mergeGeometries(parts, false)!);
  for (const p of parts) p.dispose();
  const path = o.turtle!;
  const at = new Vector3(path[0].x, path[0].y, path[0].z);
  const yaw = { value: 0 };
  const material = o.own.add(animalMaterial(o, { uAt: { value: at }, uYaw: yaw }, /* glsl */ `
    attribute float part;
    uniform vec3 uAt;
    uniform float uYaw, uWTime;
    varying vec3 vWorld;
    varying vec3 vNormal;
    varying float vPart;
    varying vec2 vLocal;
    void main() {
      vec3 p = position;
      vec3 n = normal;
      // The front flippers row together, as a sea turtle flies through the water: a slow downstroke
      // that sweeps back with the leading edge turned down, then a feathered return up and forward.
      // The back flippers trail and steer. Everything turns about its shoulder.
      float ph = uWTime * 2.4;
      if ( part > 1.5 ) {
        float side = mod( part, 2.0 ) < 0.5 ? -1.0 : 1.0;
        bool front = part < 3.5;
        vec3 pivot = front ? vec3( side * 0.15, -0.01, 0.13 ) : vec3( side * 0.15, -0.01, -0.2 );
        vec3 q = p - pivot;
        vec3 m = n;
        float flap = front ? sin( ph ) * 0.75 + 0.1 : sin( ph * 0.5 ) * 0.12;
        float sweep = front ? -cos( ph ) * 0.35 + 0.15 : 0.25 + sin( ph * 0.5 + 1.0 ) * 0.15;
        float twist = front ? cos( ph ) * 0.45 : 0.0;
        float c, s;
        // Feather about the flipper's own length.
        c = cos( side * twist ); s = sin( side * twist );
        q.yz = vec2( c * q.y - s * q.z, s * q.y + c * q.z ); m.yz = vec2( c * m.y - s * m.z, s * m.y + c * m.z );
        // Up and down about the fore-and-aft axis.
        c = cos( side * flap ); s = sin( side * flap );
        q.xy = vec2( c * q.x - s * q.y, s * q.x + c * q.y ); m.xy = vec2( c * m.x - s * m.y, s * m.x + c * m.y );
        // Back and forward about the upright.
        c = cos( side * sweep ); s = sin( side * sweep );
        q.xz = vec2( c * q.x + s * q.z, -s * q.x + c * q.z ); m.xz = vec2( c * m.x + s * m.z, -s * m.x + c * m.z );
        p = pivot + q;
        n = m;
      }
      // Each stroke lifts the body a little.
      p.y += sin( ph * 2.0 - 1.2 ) * 0.012;
      if ( part > 0.75 && part < 1.5 ) p.y += sin( uWTime * 0.6 ) * 0.01;
      vLocal = position.xz;
      float c = cos( uYaw ), s = sin( uYaw );
      p.xz = vec2( c * p.x + s * p.z, -s * p.x + c * p.z );
      n.xz = vec2( c * n.x + s * n.z, -s * n.x + c * n.z );
      vPart = part;
      vNormal = n;
      vWorld = uAt + p;
      gl_Position = projectionMatrix * viewMatrix * vec4( vWorld, 1.0 );
    }`, /* glsl */ `
    varying vec3 vWorld;
    varying vec3 vNormal;
    varying float vPart;
    varying vec2 vLocal;
    void main() {
      vec3 n = normalize( vNormal );
      if ( !gl_FrontFacing ) n = -n;
      vec3 c;
      if ( vPart < 0.25 ) {
        // Tortoiseshell: amber with dark brown flames, scutes outlined.
        vec2 q = vLocal * vec2( 9.0, 7.0 );
        vec2 cell = floor( q );
        vec2 f = fract( q ) - 0.5;
        float line = smoothstep( 0.42, 0.5, max( abs( f.x ), abs( f.y ) ) );
        float flame = noiseW( vLocal * 18.0 + hashW( cell ) * 10.0 );
        c = mix( vec3( 0.55, 0.32, 0.1 ), vec3( 0.18, 0.1, 0.05 ), smoothstep( 0.4, 0.7, flame ) );
        c = mix( c, vec3( 0.75, 0.6, 0.35 ), line * 0.5 );
      } else if ( vPart < 0.75 ) {
        c = vec3( 0.8, 0.72, 0.5 );
      } else {
        // Head and flippers: pale with dark brown scales.
        vec2 q = vLocal * 40.0;
        float scale = smoothstep( 0.35, 0.45, length( fract( q ) - 0.5 ) );
        c = mix( vec3( 0.32, 0.22, 0.12 ), vec3( 0.82, 0.74, 0.55 ), scale );
      }
      gl_FragColor = vec4( animalLight( c, n, vWorld ), 1.0 );
    }`));
  const mesh = new Mesh(g, material);
  mesh.name = 'hawksbill';
  mesh.frustumCulled = false;
  // Along the loop at 0.35 m/s, turning smoothly toward the next point.
  const lengths: number[] = [];
  let total = 0;
  for (let i = 0; i < path.length; i++) {
    const a = path[i];
    const b = path[(i + 1) % path.length];
    const l = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    lengths.push(l);
    total += l;
  }
  const point = (s: number, out: Vector3): Vector3 => {
    let d = ((s % total) + total) % total;
    for (let i = 0; i < path.length; i++) {
      if (d <= lengths[i]) {
        const a = path[i];
        const b = path[(i + 1) % path.length];
        const k = d / lengths[i];
        return out.set(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k);
      }
      d -= lengths[i];
    }
    return out.set(path[0].x, path[0].y, path[0].z);
  };
  const ahead = new Vector3();
  return {
    mesh, at,
    update: (now) => {
      const s = now * 0.35;
      point(s, at);
      point(s + 1.5, ahead);
      yaw.value = Math.atan2(ahead.x - at.x, ahead.z - at.z);
    },
  };
}
