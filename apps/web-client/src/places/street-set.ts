import {
  AdditiveBlending, BackSide, Box3, BoxGeometry, BufferGeometry, Object3D, CatmullRomCurve3, Color, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, ShaderMaterial, SphereGeometry,
  Float32BufferAttribute, TubeGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { WetGround } from '../render/wet-ground';
import type { CollisionWorld } from '../world/collision';
import { at, metreUV, plain, slab, type Kit } from '../world/kit';
import { seeded } from '../world/models';
import { facade, roomGlass } from './street-facade';

/** The colour of the drizzle hanging over the street and the harbour. */
export const FOG = 0x1b2536;

/** Where everything on Harbor Street is. The street runs along X; +Z is Noor's side. */
export const L = {
  kerbH: 0.12,
  near: { z0: 1.5, z1: 5 },
  far: { z0: -6.5, z1: -3.5 },
  road: { z0: -3.5, z1: 1.5, x0: -19.5, x1: 15 },
  /** Lanes: eastbound on Noor's side, westbound beyond. */
  laneE: 0.25,
  laneW: -2.25,
  side: { x0: -19.5, x1: -15.5 },
  quay: { x0: 11, x1: 15 },
  rail: 17.3,
  water: -1.45,
  crossing: { x0: 2, x1: 4.6, x: 3.3 },
  shelter: { x0: -3.5, x1: -0.5, z: 2.75 },
  farShelter: { x0: -8.6, x1: -5.6, z: -5.0 },
  bookshop: { x0: -11, x1: -5 },
  cafe: { x0: 4, x1: 10, door: 5.2 },
} as const;

export interface SetPieces {
  glass: ReturnType<typeof roomGlass>;
  sky: ShaderMaterial;
  water: Mesh;
  lampHeads: MeshStandardMaterial;
  lampPositions: Vector3[];
}

/** Raised pavements as x0, x1, z0, z1. */
const SLABS: [number, number, number, number][] = [
  [-20.5, 15, L.near.z0, L.near.z1], [10, 17.5, L.near.z1, 14], [15, 17.5, -70, L.near.z0],
  [-15.5, 11, L.far.z0, L.far.z1], [-15.5, -14, -70, L.far.z0], [10, 11, -70, L.far.z0], [-21, L.side.x0, -70, L.near.z0],
];

/** Height of the street surface: the pavements stand a kerb above the road. */
export function groundAt(x: number, z: number): number {
  for (const [x0, x1, z0, z1] of SLABS) if (x > x0 && x < x1 && z > z0 && z < z1) return L.kerbH;
  return 0;
}

const rect = (x0: number, x1: number, z0: number, z1: number, y: number): BufferGeometry => {
  const g = new PlaneGeometry(x1 - x0, z1 - z0);
  g.rotateX(-Math.PI / 2);
  g.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
  return g;
};

/**
 * Plain paints that differ only in colour become one mesh per kind, with the colour
 * carried by each vertex, so a strip draws a handful of batches instead of dozens.
 */
function paints(root: Group): void {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const kinds = new Map<string, { m: MeshStandardMaterial; parts: BufferGeometry[] }>();
  const casts: BufferGeometry[] = [];
  const done: Mesh[] = [];
  const plainOnes = MeshStandardMaterial.prototype.onBeforeCompile;
  root.traverse((o) => {
    const mesh = o as Mesh;
    const m = mesh.material as MeshStandardMaterial;
    if (!mesh.isMesh || !mesh.visible || mesh.children.length || Array.isArray(m) || m.type !== 'MeshStandardMaterial') return;
    if (m.map || m.emissiveMap || m.normalMap || m.roughnessMap || m.transparent || m.vertexColors || m.onBeforeCompile !== plainOnes) return;
    if (!mesh.geometry.attributes.normal) return;
    const key = [m.emissive.getHex(), m.emissiveIntensity, m.roughness, m.metalness, m.envMapIntensity, m.side].join();
    let kind = kinds.get(key);
    if (!kind) kinds.set(key, kind = { m, parts: [] });
    const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
    const g = new BufferGeometry();
    for (const n of ['position', 'normal']) {
      const a = src.attributes[n];
      const f = new Float32Array(a.count * 3);
      for (let i = 0; i < a.count; i++) for (let c = 0; c < 3; c++) f[i * 3 + c] = a.getComponent(i, c);
      g.setAttribute(n, new Float32BufferAttribute(f, 3));
    }
    const matrix = inverse.clone().multiply(mesh.matrixWorld);
    g.applyMatrix4(matrix);
    if (matrix.determinant() < 0) {
      // Mirrored: swap two corners of every triangle so it still faces out.
      for (const n of ['position', 'normal']) {
        const a = g.attributes[n].array as Float32Array;
        for (let i = 0; i < a.length; i += 9) for (let c = 0; c < 3; c++) [a[i + 3 + c], a[i + 6 + c]] = [a[i + 6 + c], a[i + 3 + c]];
      }
    }
    const count = g.attributes.position.count;
    const colour = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) colour.set([m.color.r, m.color.g, m.color.b], i * 3);
    g.setAttribute('color', new Float32BufferAttribute(colour, 3));
    kind.parts.push(g);
    if (mesh.castShadow) {
      const shade = new BufferGeometry();
      shade.setAttribute('position', g.attributes.position);
      casts.push(shade);
    }
    done.push(mesh);
  });
  for (const mesh of done) mesh.removeFromParent();
  for (const { m, parts } of kinds.values()) {
    const material = m.clone();
    material.color.set(0xffffff);
    material.vertexColors = true;
    material.name = 'paints';
    const mesh = new Mesh(mergeGeometries(parts)!, material);
    mesh.receiveShadow = true;
    mesh.userData.painted = true;
    root.add(mesh);
  }
  // Everything that casts a shadow goes into the shadow maps as one batch, on a layer
  // only the lamps' shadow cameras look at.
  if (casts.length) {
    const shade = new Mesh(mergeGeometries(casts)!, new MeshBasicMaterial());
    shade.layers.set(SHADOW_LAYER);
    shade.castShadow = true;
    shade.userData.painted = true;
    root.add(shade);
  }
}

/** The layer of shadow-only stand-ins; shadow-casting lights must enable it. */
export const SHADOW_LAYER = 1;

/**
 * Cut everything that never moves into strips along the street and merge each strip,
 * so a strip off screen, or out of a lamp's reach, is skipped. Small things get strips
 * of their own, which puddles leave out.
 */
export function strips(root: Group, wet: WetGround, merge: (g: Group, keep: (o: Object3D) => boolean) => void): void {
  root.updateMatrixWorld(true);
  const box = new Box3();
  const size = new Vector3();
  const centre = new Vector3();
  const bins = new Map<string, Group>();
  const moves: [Object3D, Group][] = [];
  const bin = (x: number, small: boolean): Group => {
    const i = x < -7 ? 0 : x < 5 ? 1 : 2;
    const key = `${i}${small}`;
    let g = bins.get(key);
    if (!g) {
      g = new Group();
      g.name = `strip${i}${small ? '-small' : ''}`;
      bins.set(key, g);
      if (small) wet.hidden.push(g);
    }
    return g;
  };
  const visit = (o: Object3D): void => {
    box.setFromObject(o);
    if (box.isEmpty()) return;
    box.getSize(size);
    if (size.x > 8 && o.children.length) {
      for (const c of [...o.children]) visit(c);
      return;
    }
    box.getCenter(centre);
    moves.push([o, bin(centre.x, Math.max(size.x, size.y, size.z) < 0.7)]);
  };
  for (const o of [...root.children]) visit(o);
  for (const [o, g] of moves) g.attach(o);
  for (const g of bins.values()) {
    root.add(g);
    paints(g);
    merge(g, (o) => o.userData.painted === true);
    // Merging leaves the kit's parent nodes behind with nothing to draw.
    const empty: Object3D[] = [];
    g.traverse((o) => { if ((o as Mesh).isMesh && !(o as Mesh).geometry.attributes.position && !o.children.length) empty.push(o); });
    for (const o of empty) o.removeFromParent();
  }
}

/**
 * A harbour town across the water, 250 to 600 m off: a waterfront of warehouses, terraces,
 * a church and cranes, taller blocks behind it and a hill line behind those, as one batch.
 * It is modelled at its true distance and drawn along the same lines of sight but pushed
 * back to the far plane, so it sits low on the horizon, never moves against the view and
 * everything nearer covers it. A shader sinks each layer into the haze over the water and
 * lights some windows. The quay lamps' streaks lie on the near water, each one running
 * from the viewer toward its lamp.
 */
function farShore(wet: WetGround): Group {
  const r = seeded(21);
  const parts: BufferGeometry[] = [];
  /** kind 0 is a building, 1 a quay lamp, 2 a red warning light that blinks, 3 the open water. */
  const put = (g: BufferGeometry, seed: number, kind: number): void => {
    const s = g.index ? g.toNonIndexed() : g;
    for (const n of Object.keys(s.attributes)) if (n !== 'position' && n !== 'normal') s.deleteAttribute(n);
    const count = s.attributes.position.count;
    s.setAttribute('info', new Float32BufferAttribute(new Float32Array(count * 2).map((_, i) => (i % 2 ? kind : seed)), 2));
    parts.push(s);
  };
  const base = L.water;
  const block = (x: number, z: number, d: number, w: number, h: number, roof: 'flat' | 'gable' | 'none', seed: number): void => {
    put(new BoxGeometry(d, h, w).translate(x + d / 2, base + h / 2, z), seed, 0);
    if (roof === 'gable') {
      // A ridge along z, so the shore shows its pitched roofs in profile.
      const ridge = new CylinderGeometry(d * 0.62, d * 0.62, w, 3, 1);
      ridge.rotateX(Math.PI / 2).rotateZ(Math.PI / 2);
      ridge.scale(1, 0.55, 1);
      put(ridge.translate(x + d / 2, base + h + d * 0.16, z), seed, 0);
    }
  };
  /** The waterfront bows away from the harbour mouth, so the town is not one flat wall. */
  const shoreAt = (z: number): number => 265 + 0.00035 * (z - 20) ** 2;
  const lamps: [number, number, number][] = [];
  // The waterfront: warehouses on the quay, terraces and the odd taller house.
  let z = -520;
  while (z < 520) {
    const w = 6 + r() * 12;
    const front = shoreAt(z);
    const kind = r();
    const seed = r();
    if (kind < 0.2) {
      block(front + 2 + r() * 3, z + w, 18, w * 2.2, 6 + r() * 4, 'gable', seed);
      z += w * 2.2 + 2;
      continue;
    }
    if (kind > 0.93) { z += w * 1.5; continue; }
    const h = 7 + r() * 8 + (r() < 0.15 ? 6 + r() * 8 : 0);
    block(front + 4 + r() * 6, z + w / 2, 12, w, h, r() < 0.5 ? 'gable' : 'flat', seed);
    if (r() < 0.35) put(new BoxGeometry(3, 1.8, Math.min(w * 0.4, 3.5)).translate(front + 10, base + h + 0.9, z + w / 2), seed, 0);
    z += w + r() * 2;
  }
  // A second row on rising ground: taller blocks, a hotel, more space between.
  z = -560;
  while (z < 560) {
    const w = 10 + r() * 16;
    const h = 12 + r() * 14 + Math.exp(-((z - 40) ** 2) / 20000) * r() * 16;
    block(shoreAt(z) + 45 + r() * 30, z + w / 2, 16, w, h, r() < 0.3 ? 'gable' : 'flat', r());
    z += w + 4 + r() * 14;
  }
  // The church spire and a clock tower on the front row.
  const spire = shoreAt(-30) + 12;
  put(new BoxGeometry(7, 20, 7).translate(spire, base + 10, -30), 0.37, 0);
  put(new CylinderGeometry(0.25, 4, 16, 8).translate(spire, base + 28, -30), 0.37, 0);
  put(new BoxGeometry(5, 26, 5).translate(shoreAt(110) + 8, base + 13, 110), 0.55, 0);
  put(new CylinderGeometry(0.12, 3.2, 6, 4).rotateY(Math.PI / 4).translate(shoreAt(110) + 8, base + 29, 110), 0.55, 0);
  // Container cranes on the docks to the south, each with a red light on top.
  for (const [cz, turn] of [[-150, 0.2], [-180, -0.1], [-215, 0.05]] as const) {
    const cx = shoreAt(cz) - 2;
    for (const dz of [-5, 5]) for (const dx of [-4, 4]) put(new BoxGeometry(1, 32, 1).translate(cx + dx, base + 16, cz + dz), 0.12, 0);
    put(new BoxGeometry(9, 2, 12).translate(cx, base + 31, cz), 0.12, 0);
    put(new BoxGeometry(60, 1.5, 2).rotateY(turn).translate(cx - 10, base + 36, cz), 0.12, 0);
    put(new BoxGeometry(1.2, 1.2, 1.2).translate(cx, base + 38, cz), 0.12, 2);
  }
  // Hills behind the town: a ragged ridge line, hazed almost to the sky.
  for (let hz = -700; hz < 700; hz += 40) {
    const h = 22 + 14 * Math.sin(hz * 0.006 + 1.3) + 8 * Math.sin(hz * 0.021) + r() * 4;
    put(new BoxGeometry(40, h, 44).translate(shoreAt(hz) + 260, base + h / 2, hz), 0.02 + r() * 0.05, 0);
  }
  // The quay wall and its lamps.
  for (let qz = -560; qz < 560; qz += 40) put(new BoxGeometry(6, 2, 41).translate(shoreAt(qz) - 1, base + 0.5, qz), 0.05, 0);
  for (let lz = -520; lz < 520; lz += 9 + r() * 7) {
    const seed = r();
    const lx = shoreAt(lz) - 3;
    put(new BoxGeometry(0.9, 0.9, 0.9).translate(lx, base + 6, lz), seed, 1);
    lamps.push([lx, lz, seed]);
  }
  // The open water out to the town, where the near harbour plane ends.
  put(new PlaneGeometry(1200, 1400).rotateX(-Math.PI / 2).translate(L.rail + 600, base, 0), 0.5, 3);

  const far = /* glsl */`
    // Same line of sight, a set distance off, then pushed to the far plane.
    vec4 farClip( vec3 world ) {
      vec3 eye = world - cameraPosition;
      vec4 c = projectionMatrix * viewMatrix * vec4( cameraPosition + normalize( eye ) * 90.0, 1.0 );
      c.z = c.w * 0.99999;
      return c;
    }`;
  const shore = new Mesh(mergeGeometries(parts)!, new ShaderMaterial({
    fog: false,
    uniforms: { time: wet.uniforms.wetTime, fogTint: { value: new Color(FOG) } },
    vertexShader: /* glsl */`
      attribute vec2 info;
      varying vec3 vWorld; varying vec3 vNormal; varying vec2 vInfo;
      ${far}
      void main() {
        vInfo = info;
        vNormal = normal;
        vWorld = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
        gl_Position = farClip( vWorld );
      }`,
    fragmentShader: /* glsl */`
      uniform float time; uniform vec3 fogTint;
      varying vec3 vWorld; varying vec3 vNormal; varying vec2 vInfo;
      float hash( vec2 p ) { p = fract( p * vec2( 127.1, 311.7 ) ); p += dot( p, p + 19.19 ); return fract( p.x * p.y ); }
      void main() {
        float seed = vInfo.x;
        float height = vWorld.y - ( ${L.water.toFixed(2)} );
        float dist = length( vWorld.xz - cameraPosition.xz );
        // Haze: deeper with distance, thickest low over the water, warmed by the town's own light.
        float haze = clamp( 1.0 - exp( -dist * 0.0022 ), 0.0, 0.94 );
        haze = mix( haze, 1.0, 0.3 * exp( -height * 0.2 ) );
        vec3 mist = vec3( 0.07, 0.078, 0.1 ) + vec3( 0.045, 0.027, 0.012 ) * exp( -height * 0.12 );
        if ( vInfo.y > 2.5 ) {
          // Open water: dark, lifting into the haze toward the far side.
          // Starts as the fogged near water ends, lifting into the haze toward the far side.
          // Lifted slowly and over a long way, so the haze never gathers into a pale band.
          float toward = smoothstep( 100.0, 1100.0, dist );
          vec3 sea = mix( fogTint, mist * 0.75, toward * toward * 0.7 );
          // The last sliver before the horizon takes the low sky's colour: no ruled line where water meets sky.
          vec3 eye = normalize( vWorld - cameraPosition );
          vec3 low = vec3( 0.1, 0.15, 0.25 ) + vec3( 0.16, 0.09, 0.05 ) * smoothstep( -0.3, 1.0, eye.x );
          sea = mix( sea, low, smoothstep( -0.01, -0.0005, eye.y ) * 0.7 );
          gl_FragColor = vec4( sea, 1.0 );
          return;
        }
        vec3 body = vec3( 0.016, 0.018, 0.024 ) * ( 0.6 + 0.8 * seed ) * ( 0.75 + 0.25 * abs( vNormal.x ) );
        vec3 c = mix( body, mist, haze );
        if ( vInfo.y > 1.5 ) {
          c = vec3( 6.0, 0.3, 0.2 ) * step( 0.5, fract( time * 0.5 + seed ) );
        } else if ( vInfo.y > 0.5 ) {
          c = vec3( 4.0, 2.6, 1.3 ) * ( 0.8 + 0.2 * seed );
        } else if ( abs( vNormal.y ) < 0.5 ) {
          // Windows: each building its own spacing, whole floors lit or dark, warm and a few cool.
          vec3 side = normalize( cross( vec3( 0.0, 1.0, 0.0 ), vNormal ) );
          vec2 size = vec2( 1.5 + fract( seed * 13.1 ) * 1.4, 2.9 + fract( seed * 5.7 ) * 0.7 );
          vec2 at = vec2( dot( vWorld, side ), height - 1.6 );
          vec2 cell = floor( at / size );
          vec2 f = fract( at / size );
          float busy = 0.02 + 0.28 * fract( seed * 7.3 ) * fract( seed * 7.3 );
          float floorLit = step( hash( vec2( cell.y, seed * 31.0 ) ), 0.4 ) * 2.2 + 0.25;
          float lit = step( hash( cell + seed * 71.0 ), busy * floorLit ) * step( 0.0, cell.y );
          float pane = step( 0.3, f.x ) * step( f.x, 0.7 ) * step( 0.3, f.y ) * step( f.y, 0.72 );
          float tone = hash( cell + 3.1 );
          vec3 warm = tone > 0.88 ? vec3( 0.7, 0.85, 1.1 ) : mix( vec3( 1.6, 0.8, 0.32 ), vec3( 1.35, 1.0, 0.62 ), tone );
          c += warm * lit * pane * ( 0.25 + 0.9 * hash( cell + 9.7 ) ) * ( 1.0 - haze * 0.75 );
          // Shops and bars along the waterfront glow at street level.
          c += vec3( 0.2, 0.1, 0.04 ) * exp( -pow( height - 2.8, 2.0 ) * 0.25 ) * ( 0.3 + 0.7 * hash( floor( at.xx / 7.0 ) + seed ) ) * ( 1.0 - haze * 0.5 );
        }
        gl_FragColor = vec4( c, 1.0 );
      }`,
  }));
  shore.frustumCulled = false;
  // Drawn after the sky dome and before anything nearer.
  shore.renderOrder = -1;
  // Streaks of the quay lamps on the near water: a strip per lamp, laid out each frame by
  // the vertex shader along the line from the viewer toward the lamp.
  const lamp: number[] = [];
  const corner: number[] = [];
  const index: number[] = [];
  for (const [i, [lx, lz, seed]] of lamps.entries()) {
    for (const [u, v] of [[0, -1], [0, 1], [1, -1], [1, 1]]) { lamp.push(lx, lz, seed); corner.push(u, v); }
    const k = i * 4;
    index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  const strip = new BufferGeometry();
  strip.setAttribute('position', new Float32BufferAttribute(new Float32Array(lamp.length), 3));
  strip.setAttribute('lamp', new Float32BufferAttribute(lamp, 3));
  strip.setAttribute('corner', new Float32BufferAttribute(corner, 2));
  strip.setIndex(index);
  const water = new Mesh(strip, new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false,
    uniforms: { time: wet.uniforms.wetTime },
    vertexShader: /* glsl */`
      attribute vec3 lamp; attribute vec2 corner;
      varying vec2 vUv; varying float vSeed; varying float vFar;
      void main() {
        vec2 to = lamp.xy - cameraPosition.xz;
        float d = length( to );
        vec2 dir = to / d;
        vec2 across = vec2( -dir.y, dir.x );
        // From 14 m out to the edge of the near water; as wide as the lamp looks from here.
        float along = mix( 14.0, 115.0, corner.x );
        vec2 p = cameraPosition.xz + dir * along + across * corner.y * ( 0.12 + along * 0.0045 );
        vUv = vec2( corner.x, corner.y * 0.5 + 0.5 );
        vSeed = lamp.z;
        vFar = along;
        vec3 world = vec3( p.x, ${(L.water + 0.03).toFixed(2)}, p.y );
        gl_Position = projectionMatrix * viewMatrix * vec4( world, 1.0 );
        // Hide the strip of a lamp out of sight behind the viewer.
        if ( dot( dir, normalize( vec2( -viewMatrix[0][2], -viewMatrix[2][2] ) ) ) < 0.0 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
      }`,
    fragmentShader: /* glsl */`
      uniform float time; varying vec2 vUv; varying float vSeed; varying float vFar;
      void main() {
        float along = vUv.x;
        float across = abs( vUv.y - 0.5 ) * 2.0;
        // Broken into glints of uneven length that drift with the swell.
        float row = vFar * 1.3 + vSeed * 57.0 - time * 1.1;
        float k = floor( row );
        float glint = fract( sin( k * 12.9898 + vSeed * 78.233 ) * 43758.5453 );
        float lit = step( 0.45, glint ) * smoothstep( 0.0, 0.25, fract( row ) ) * ( 1.0 - smoothstep( 0.45, 0.9, fract( row ) ) );
        float wide = 0.35 + 0.65 * fract( glint * 7.31 );
        float a = smoothstep( 0.0, 0.7, along ) * ( 1.0 - smoothstep( 0.1, wide, across ) ) * lit * ( 0.4 + 0.6 * glint );
        gl_FragColor = vec4( vec3( 1.0, 0.66, 0.34 ) * a * 0.7, 1.0 );
      }`,
  }));
  water.frustumCulled = false;
  const g = new Group();
  g.add(shore, water);
  return g;
}

/** Ground, buildings, sky and harbour: everything that never moves. */
export async function buildSet(kit: Kit, scene: Object3D, fixed: Group, world: CollisionWorld, wet: WetGround): Promise<SetPieces> {
  const [asphalt, paving, brick, plaster, plaster2, plaster3] = await Promise.all([
    kit.surface('asphalt_02', { size: 3.2, color: 0x8a8a8c, env: 0.25 }),
    kit.surface('concrete_pavement_02', { size: 1.8, color: 0xa29e98, env: 0.25 }),
    kit.surface('red_brick_03', { size: 1.4, color: 0xb08070 }),
    kit.surface('painted_plaster_wall', { size: 2.4, color: 0xc9bca4, grey: true, normal: 0.8 }),
    kit.surface('painted_plaster_wall', { size: 2.4, color: 0x7f948f, grey: true, normal: 0.8 }),
    kit.surface('painted_plaster_wall', { size: 2.4, color: 0x8d8178, grey: true, normal: 0.8 }),
  ]);
  const brickDark = await kit.surface('red_brick_03', { size: 1.4, color: 0x7d6a64 });

  // Road: one mesh for every carriageway, with water pooling along the gutters.
  wet.wet(asphalt, {
    puddles: 0.34, scale: 2.6, sheen: 0.75, gloss: 0.03, darken: 0.55,
    mask: 'smoothstep( 0.9, 0.0, abs( p.y - 1.25 ) ) * 0.35 + smoothstep( 0.9, 0.0, abs( p.y + 3.25 ) ) * 0.3 + smoothstep( 0.5, 0.0, abs( p.y + 1.0 ) ) * 0.08',
  });
  const road = new Mesh(metreUV(mergeGeometries([
    rect(L.road.x0, L.road.x1, L.road.z0, L.road.z1, 0),
    rect(L.side.x0, L.side.x1, -70, L.road.z0, 0),
    rect(L.quay.x0, L.quay.x1, -70, L.road.z0, 0),
    rect(-40, L.side.x0, -70, -60, 0),
  ])!), asphalt);
  road.receiveShadow = true;
  scene.add(road);
  wet.attach(road);

  // Pavements are raised slabs; their tops take the reflection too.
  wet.wet(paving, { puddles: 0.16, scale: 1.4, sheen: 0.55, gloss: 0.05, darken: 0.45 });
  const top: BufferGeometry[] = [];
  for (const [x0, x1, z0, z1] of SLABS) {
    top.push(rect(x0, x1, z0, z1, L.kerbH));
  }
  const pavement = new Mesh(metreUV(mergeGeometries(top)!), paving);
  pavement.receiveShadow = true;
  scene.add(pavement);
  wet.attach(pavement);

  // Granite kerbs along every edge where pavement meets road.
  const granite = plain(0x77756f, 0.38, 0, { envMapIntensity: 0.5 });
  const kerb = (x0: number, z0: number, x1: number, z1: number): void => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const pieces = Math.max(1, Math.round(len / 0.9));
    for (let i = 0; i < pieces; i++) {
      const k = (i + 0.5) / pieces;
      // Plain blocks: at kerb height a bevel is not seen, and there are a few hundred of them.
      const s = new Mesh(new BoxGeometry(len / pieces - 0.006, 0.16, 0.16), granite);
      s.receiveShadow = true;
      s.position.set(x0 + (x1 - x0) * k, 0.045, z0 + (z1 - z0) * k);
      s.rotation.y = Math.atan2(x1 - x0, z1 - z0) + Math.PI / 2;
      fixed.add(s);
    }
  };
  kerb(-19.5, L.near.z0 + 0.08, 15, L.near.z0 + 0.08);
  kerb(-15.5, L.far.z1 - 0.08, 11, L.far.z1 - 0.08);
  kerb(15.08, L.near.z0, 15.08, -45);
  kerb(10.92, L.far.z1, 10.92, -45);
  kerb(-15.42, L.far.z1, -15.42, -45);
  kerb(-19.58, L.near.z0, -19.58, -45);

  // Sides of the raised paving, so the slab edge never shows a gap.
  const sideFaces = plain(0x5e5c58, 0.6);
  for (const [x0, x1, z0, z1] of [[-20.5, 15, L.near.z0, L.near.z0 + 0.02], [-15.5, 11, L.far.z1 - 0.02, L.far.z1]]) {
    for (let a = x0; a < x1 - 0.01; a += 6) {
      const b = Math.min(a + 6, x1);
      const face = at(slab(b - a, L.kerbH, z1 - z0, sideFaces, 0.002), (a + b) / 2, L.kerbH / 2, (z0 + z1) / 2);
      face.castShadow = false;
      fixed.add(face);
    }
  }

  // Buildings. Window glass is shared, so lit rooms vary by where they are.
  const glass = roomGlass();
  const trimLight = new Color(0xb9b2a6);
  const trimDark = new Color(0x55524e);
  const near = async (x1: number, spec: Parameters<typeof facade>[1]): Promise<number> => {
    const b = await facade(kit, spec);
    fixed.add(at(b.group, x1, 0, L.near.z1, Math.PI));
    world.box(`house${x1}`, x1 - b.width / 2, L.near.z1 + 4, b.width, 8, { y1: b.height, camera: true });
    return b.width;
  };
  const far = async (x0: number, spec: Parameters<typeof facade>[1]): Promise<number> => {
    const b = await facade(kit, spec);
    fixed.add(at(b.group, x0, 0, L.far.z0));
    world.box(`house${x0}`, x0 + b.width / 2, L.far.z0 - 4, b.width, 8, { y1: b.height, camera: true });
    return b.width;
  };
  await near(-14, { bays: ['small', 'offset'], floors: 4, wall: plaster2, glass, trim: trimLight, seed: 1 });
  await near(-2, { bays: ['large', 'large', 'large', 'double'], floors: 4, shops: [1, 2], wall: brick, glass, trim: trimLight, seed: 2 });
  await near(10, { bays: ['balcony', 'small', 'small', 'double'], floors: 3, shops: [0, 1, 2], wall: plaster, glass, trim: trimDark, seed: 3 });
  await far(-14, { bays: ['offset', 'large', 'offset'], floors: 4, wall: plaster3, glass, trim: trimLight, seed: 4 });
  await far(-5, { bays: ['small', 'double', 'large', 'double', 'small'], floors: 3, shops: [1, 2], wall: plaster2, glass, trim: trimDark, seed: 5 });
  // The west end closes the street; another block lines the quay road.
  const west = await facade(kit, { bays: ['large', 'offset', 'large', 'offset', 'large', 'offset', 'large'], floors: 4, wall: brickDark, glass, trim: trimLight, seed: 6 });
  fixed.add(at(west.group, -21, 0, 6, Math.PI / 2));
  world.box('west', -25, 0, 8, 40, { y1: 13, camera: true });
  const quayBlock = await facade(kit, { bays: ['double', 'small', 'double', 'small', 'double'], floors: 3, wall: plaster, glass, trim: trimDark, seed: 7, depth: 5 });
  fixed.add(at(quayBlock.group, 10, 0, -6.6, Math.PI / 2));
  const sideBlock = await facade(kit, { bays: ['offset', 'small', 'offset', 'small'], floors: 4, wall: plaster3, glass, trim: trimLight, seed: 8 });
  fixed.add(at(sideBlock.group, -14, 0, -27.7, -Math.PI / 2));
  world.box('side', -11, -12, 6, 12, { y1: 12, camera: true });
  world.box('quayside', 8, -12, 6, 12, { y1: 10, camera: true });
  // Harbour office on the corner plaza.
  const office = await facade(kit, { bays: ['small', 'plain'], floors: 2, wall: brickDark, glass, trim: trimLight, seed: 9, depth: 3 });
  fixed.add(at(office.group, 16, 0, 8, Math.PI));
  world.box('office', 13, 9.6, 6.2, 3.4, { y1: 6.5, camera: true });

  // Sky after dusk: deep blue overhead, a lit band where the harbour town glows.
  const sky = new ShaderMaterial({
    side: BackSide, depthWrite: false, fog: false,
    uniforms: { gain: { value: 1 } },
    vertexShader: 'varying vec3 vDir; void main() { vDir = normalize( position ); gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
    fragmentShader: /* glsl */`
      varying vec3 vDir; uniform float gain;
      float h( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
      float n( vec2 p ) { vec2 i = floor( p ); vec2 f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h( i ), h( i + vec2( 1, 0 ) ), f.x ), mix( h( i + vec2( 0, 1 ) ), h( i + vec2( 1, 1 ) ), f.x ), f.y ); }
      void main() {
        float y = vDir.y;
        vec3 zenith = vec3( 0.012, 0.025, 0.065 );
        vec3 mid = vec3( 0.035, 0.075, 0.17 );
        vec3 low = vec3( 0.1, 0.15, 0.25 );
        vec3 c = mix( low, mid, smoothstep( 0.0, 0.25, y ) );
        c = mix( c, zenith, smoothstep( 0.2, 0.8, y ) );
        // Town glow over the harbour, to the east.
        c += vec3( 0.16, 0.09, 0.05 ) * exp( -max( y, 0.0 ) * 9.0 ) * smoothstep( -0.3, 1.0, vDir.x );
        float cloud = n( vDir.xz / max( y + 0.25, 0.05 ) * 2.0 ) * 0.6 + n( vDir.xz / max( y + 0.25, 0.05 ) * 5.0 ) * 0.4;
        c *= 0.75 + 0.5 * cloud * smoothstep( 0.0, 0.3, y );
        gl_FragColor = vec4( c * gain, 1.0 );
      }`,
  });
  const dome = new Mesh(new SphereGeometry(95, 32, 16), sky);
  dome.frustumCulled = false;
  dome.renderOrder = -2;
  scene.add(dome);

  // Harbour: a stone quay edge, the railing, then water out to a far shore.
  const stone = plain(0x4a4844, 0.85);
  fixed.add(at(slab(0.5, 1.7, 90, stone, 0.03), L.rail + 0.45, -0.73, -25));
  fixed.add(at(slab(8, 1.7, 0.5, stone, 0.03), 13.7, -0.73, 14.2));
  const iron = plain(0x1f2326, 0.42, 0.65);
  for (let z = -40; z <= 13.6; z += 1.8) {
    const post = new Mesh(new CylinderGeometry(0.03, 0.035, 1.05, 10), iron);
    post.position.set(L.rail, L.kerbH + 0.52, z);
    post.castShadow = true;
    fixed.add(post);
  }
  for (const [y, r] of [[1.06, 0.03], [0.62, 0.016], [0.34, 0.016]] as const) {
    const bar = new Mesh(new CylinderGeometry(r, r, 54, 10), iron);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(L.rail, L.kerbH + y, -13.2);
    bar.castShadow = true;
    fixed.add(bar);
  }
  world.box('rail', L.rail + 0.1, -20, 0.2, 80);
  const waterMat = wet.wet(new MeshStandardMaterial({ color: 0x0a1418, roughness: 0.1, metalness: 0, envMapIntensity: 0.4 }), { water: true, gloss: 0.06 });
  // Out past the far plane on every side, and round the end of the quay too, so the water
  // never stops at a straight edge: the fog takes it and the far shore's open water goes on.
  const water = new Mesh(mergeGeometries([
    new PlaneGeometry(800, 1000).rotateX(-Math.PI / 2).translate(L.rail + 400.5, 0, 0),
    new PlaneGeometry(200, 486).rotateX(-Math.PI / 2).translate(L.rail + 0.5 - 100, 0, 14.45 + 243),
  ])!, waterMat);
  water.position.set(0, L.water, 0);
  scene.add(water);
  wet.attach(water);

  // The far shore across the harbour, seen through the drizzle.
  scene.add(farShore(wet));

  // Street lamps along both kerbs; the sodium heads are bright enough to bake.
  const lampHeads = new MeshStandardMaterial({ color: 0x000000, emissive: 0xffa04a, emissiveIntensity: 9 });
  const lampGlass = new MeshStandardMaterial({ color: 0x1a1208, emissive: 0xff9a40, emissiveIntensity: 2.6, roughness: 0.3, side: 2 });
  const lampPositions: Vector3[] = [];
  const lamp = async (x: number, z: number, yaw: number): Promise<void> => {
    const g = await kit.put(fixed, 'street_lamp_01', x, L.kerbH, z, yaw);
    g.traverse((o) => {
      const m = o as Mesh;
      if (m.isMesh && /bulb/.test((m.material as MeshStandardMaterial).name)) m.material = lampHeads;
      if (m.isMesh && /glass/.test((m.material as MeshStandardMaterial).name)) m.material = lampGlass;
    });
    world.post(`lamp${x}`, x, z, 0.12);
    lampPositions.push(new Vector3(x, 3.6, z));
  };
  for (const x of [-17, -9.5, -1, 6.5, 13.5]) await lamp(x, L.near.z0 + 0.45, Math.PI);
  for (const x of [-12.5, -4, 8.5]) await lamp(x, L.far.z1 - 0.45, 0);
  for (const z of [-8, 7]) await lamp(L.rail - 0.5, z, -Math.PI / 2);

  // Wires sagging across the street between the upper floors.
  const wire = plain(0x15171a, 0.6);
  for (const [x0, x1, y] of [[-12, -10, 8.2], [-4.5, -3.5, 7.1], [1.5, 2.5, 7.6], [7.5, 9, 6.6]]) {
    const curve = new CatmullRomCurve3([new Vector3(x0, y, L.far.z0 + 0.1), new Vector3((x0 + x1) / 2, y - 0.75, -1), new Vector3(x1, y + 0.2, L.near.z1 - 0.1)]);
    fixed.add(new Mesh(new TubeGeometry(curve, 24, 0.012, 5), wire));
  }

  return { glass, sky, water, lampHeads, lampPositions };
}
