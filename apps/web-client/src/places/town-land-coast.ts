import {
  AdditiveBlending, BackSide, ConeGeometry, CylinderGeometry, DoubleSide, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Quaternion,
  ShaderMaterial, SphereGeometry, Vector3, type BufferGeometry,
} from 'three';
import type { Hour } from '../play/beats';
import { at, metreUV, slab } from '../world/kit';
import { seeded } from '../world/models';
import type { TownBuild } from './town-build';
import { noise2, roadDistance, terrainHeight } from './town-land-ground';
import { AIR, FOG_GLSL } from './town-sky-dome';
import { centreLine, groundAt, landHeight, ROADS, SHORE, shoreDistance, SPOTS, TOWN } from './town-plan';

export interface CoastMaterials { stone: MeshStandardMaterial; white: MeshStandardMaterial; rock: MeshStandardMaterial; iron: MeshStandardMaterial; wood: MeshStandardMaterial; steel: MeshStandardMaterial; glass: MeshStandardMaterial; concrete: MeshStandardMaterial }

/** The lighthouse stands just south of its stand, its door toward it. */
export const LIGHTHOUSE = { x: SPOTS.lighthouse.x, z: SPOTS.lighthouse.z + 4.6, base: 2.5, height: 13.5 };

const m4 = new Matrix4();
const q = new Quaternion();
const up = new Vector3(0, 1, 0);

/** Lighthouse, rocks along the eastern shore, guard rails on the coast road, the lay-by and the bus shelter. */
export async function coast(c: TownBuild, m: CoastMaterials): Promise<void> {
  lighthouse(c, m);
  rocks(c, m.rock);
  guardRails(c, m);
  await layBy(c, m);
  busShelter(c, m);
}

function lighthouse(c: TownBuild, m: CoastMaterials): void {
  const { x, z, base: r0, height: H } = LIGHTHOUSE;
  // Rest it on the lowest ground under its plinth, so no side floats.
  let y = Infinity;
  for (let a = 0; a < 6.28; a += 0.5) y = Math.min(y, terrainHeight(x + Math.cos(a) * 3.4, z + Math.sin(a) * 3.4));
  const g = new Group();
  const red = new MeshStandardMaterial({ name: 'lighthouse red', color: 0x9a2b22, roughness: 0.55 });
  const dark = new MeshStandardMaterial({ name: 'lighthouse cap', color: 0x1f2325, roughness: 0.45, metalness: 0.4 });
  const plinth = new Mesh(new CylinderGeometry(3.3, 3.6, 1.6, 10), m.stone);
  g.add(at(plinth, 0, 0.4, 0));
  const tower = new Mesh(new CylinderGeometry(r0 * 0.68, r0, H, 28, 6), m.white);
  g.add(at(tower, 0, 1.2 + H / 2, 0));
  for (const [y0, h] of [[H * 0.42, 1.6], [H * 0.78, 1.6]]) {
    const k = 1 - (y0 + h / 2) / H;
    const rr = r0 * (0.68 + 0.32 * k) + 0.015;
    g.add(at(new Mesh(new CylinderGeometry(rr - 0.02, rr + 0.02, h, 28, 1, true), red), 0, 1.2 + y0 + h / 2, 0));
  }
  const top = 1.2 + H;
  // Gallery with its railing, the lantern room, a domed cap and a vane.
  g.add(at(new Mesh(new CylinderGeometry(r0 * 0.95, r0 * 0.72, 0.35, 28), dark), 0, top + 0.17, 0));
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    g.add(at(new Mesh(new CylinderGeometry(0.025, 0.025, 1, 5), dark), Math.cos(a) * r0 * 0.9, top + 0.85, Math.sin(a) * r0 * 0.9));
  }
  const ring = new Mesh(new CylinderGeometry(r0 * 0.92, r0 * 0.92, 0.05, 28, 1, true), dark);
  g.add(at(ring, 0, top + 1.35, 0));
  const glassR = 1.15;
  g.add(at(new Mesh(new CylinderGeometry(glassR + 0.05, glassR + 0.05, 0.5, 16), dark), 0, top + 0.6, 0));
  const pane = new Mesh(new CylinderGeometry(glassR, glassR, 1.7, 16, 1, true), m.glass);
  g.add(at(pane, 0, top + 1.7, 0));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    g.add(at(new Mesh(new CylinderGeometry(0.04, 0.04, 1.75, 5), dark), Math.cos(a) * glassR, top + 1.7, Math.sin(a) * glassR));
  }
  const lens = new Mesh(new SphereGeometry(0.45, 16, 10), m.glass);
  g.add(at(lens, 0, top + 1.65, 0));
  g.add(at(new Mesh(new SphereGeometry(glassR + 0.12, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), red), 0, top + 2.55, 0));
  g.add(at(new Mesh(new CylinderGeometry(0.03, 0.05, 1.2, 6), dark), 0, top + 3.6, 0));
  g.add(at(new Mesh(new SphereGeometry(0.12, 10, 6), dark), 0, top + 3.3, 0));
  // The door faces north, toward the stand, up two steps.
  const door = new Group();
  door.add(at(slab(1.2, 2.3, 0.18, m.stone, 0.02), 0, 1.15, 0));
  door.add(at(slab(0.92, 2.05, 0.08, new MeshStandardMaterial({ name: 'lighthouse door', color: 0x1f4436, roughness: 0.5 }), 0.01), 0, 1.03, -0.08));
  door.add(at(slab(0.05, 0.05, 0.05, m.steel, 0.01), 0.32, 1.05, -0.14));
  g.add(at(door, 0, 1.2, -r0 + 0.05));
  for (let i = 0; i < 2; i++) g.add(at(slab(1.6, 0.2, 0.45, m.stone, 0.02), 0, 1.1 - i * 0.2 - 0.1, -3.55 - i * 0.4));
  g.position.set(x, y, z);
  g.traverse((o) => { if ((o as Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  c.fixed.add(g);
  const block = c.world.post('lighthouse', x, z, 3.55, top + 3);
  block.blocksCamera = true;
  const lampY = y + top + 1.65;
  c.lamps.push({ at: new Vector3(x, lampY, z), color: 0xfff0d0, power: 60, reach: 30 });
  c.glows.push({ material: m.glass, golden: 0, night: 5, late: 6 });
  // A small lamp over the door, so the way in can be found at night.
  const lantern = new MeshStandardMaterial({ name: 'door lamp', color: 0x111111, emissive: 0xffc68a, emissiveIntensity: 0 });
  c.glows.push({ material: lantern, golden: 0, night: 5, late: 5 });
  const doorLamp = new Vector3(x + 0.85, y + 1.2 + 2.6, z - r0 - 0.12);
  c.fixed.add(at(slab(0.18, 0.26, 0.18, lantern, 0.02), doorLamp.x, doorLamp.y, doorLamp.z));
  c.fixed.add(at(slab(0.26, 0.04, 0.26, m.iron, 0.01), doorLamp.x, doorLamp.y + 0.15, doorLamp.z));
  c.lamps.push({ at: doorLamp.clone().setZ(doorLamp.z - 0.3), color: 0xffc68a, power: 8, reach: 10 });
  beam(c, new Vector3(x, lampY, z));
}

/**
 * The lamp's two beams sweeping slowly round, visible only where there is mist to catch
 * them, and a flash whenever one swings past the viewer.
 */
function beam(c: TownBuild, from: Vector3): void {
  const LEN = 170;
  const cone = new ConeGeometry(9, LEN, 24, 1, true);
  // Apex at the lantern, opening along +x.
  cone.translate(0, -LEN / 2, 0).rotateZ(Math.PI / 2);
  const material = new ShaderMaterial({
    uniforms: { ...AIR, uOn: { value: 0 }, uFrom: { value: from } },
    transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vAlong;
      void main() {
        vec4 w = modelMatrix * vec4( position, 1.0 );
        vWorld = w.xyz;
        vNormal = normalize( mat3( modelMatrix ) * normal );
        vAlong = clamp( position.x / ${LEN.toFixed(1)}, 0.0, 1.0 );
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOn;
      uniform vec3 uFrom;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vAlong;
      ${FOG_GLSL}
      uniform vec3 uFog;
      uniform float uFogDensity;
      void main() {
        vec3 v = normalize( vWorld - cameraPosition );
        // Brightest seen side-on through the beam's core, faint at its edges and far end.
        vec3 axis = normalize( vWorld - uFrom );
        float core = pow( 1.0 - abs( dot( v, axis ) ), 0.5 );
        float fade = exp( -vAlong * 3.2 ) * smoothstep( 0.0, 0.02, vAlong );
        float mist = 0.35 + uFogDensity * 140.0;
        float d = length( vWorld - cameraPosition );
        // Faint where the eye grazes the cone's skin, so the beam has no hard edge.
        float soft = pow( abs( dot( normalize( vNormal ), v ) ), 3.0 );
        float k = fade * mist * uOn * soft * ( 0.3 + 0.7 * core ) * ( 1.0 - fogAmount( d, uFogDensity * 0.7 ) );
        gl_FragColor = vec4( vec3( 1.0, 0.94, 0.8 ) * k * 0.05, 1.0 );
      }`,
  });
  const turn = new Group();
  turn.position.copy(from);
  const a = new Mesh(cone, material);
  const b = new Mesh(cone, material);
  b.rotation.y = Math.PI;
  a.rotation.z = b.rotation.z = -0.03;
  turn.add(a, b);
  for (const k of [a, b]) { k.frustumCulled = false; k.renderOrder = 5; }
  c.scene.add(turn);
  // The flash: a bright soft disc at the lantern, strongest when a beam points at the viewer.
  const flash = new Mesh(new SphereGeometry(1, 16, 8), new ShaderMaterial({
    uniforms: { uK: { value: 0 } }, transparent: true, depthWrite: false, blending: AdditiveBlending, side: BackSide, fog: false,
    vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform float uK; varying vec3 vN; varying vec3 vV; void main(){ float r = abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(vec3(1.0,0.95,0.85) * pow(r, 6.0) * uK, 1.0); }',
  }));
  flash.position.copy(from);
  flash.scale.setScalar(2.5);
  flash.frustumCulled = false;
  c.scene.add(flash);
  let on = 0;
  c.tints.push({ apply: (hour: Hour) => { on = hour === 'golden' ? 0 : 1; turn.visible = flash.visible = on > 0; material.uniforms.uOn.value = on; } });
  const toEye = new Vector3();
  c.ticks.push((_dt, now, camera) => {
    if (!on) return;
    const angle = now * ((Math.PI * 2) / 9);
    turn.rotation.y = angle;
    toEye.subVectors(camera, from).setY(0).normalize();
    // The beam along +x after turning by `angle` about y points at (cos, -sin).
    const facing = Math.abs(toEye.x * Math.cos(angle) - toEye.z * Math.sin(angle));
    (flash.material as ShaderMaterial).uniforms.uK.value = 0.4 + Math.pow(facing, 60) * 14;
  });
}

/** A few rock shapes, lumpy and flattened, used for every boulder along the shore. */
function rockShape(seed: number): BufferGeometry {
  const g = new IcosahedronGeometry(1, 1);
  const p = g.attributes.position;
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 0.72 + noise2(v.x * 1.7 + seed * 3.1, v.z * 1.7 + v.y * 2.3) * 0.55;
    v.multiplyScalar(k);
    v.y *= 0.62;
    if (v.y < -0.2) v.y = -0.2 - (v.y + 0.2) * 0.3;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  // Welding by position keeps neighbouring faces displaced alike, then flat normals per face read as rock.
  const out = metreUV(g);
  out.computeVertexNormals();
  return out;
}

/** Boulders along the eastern shore and under the cliffs, a scatter on the western beach. */
function rocks(c: TownBuild, material: MeshStandardMaterial): void {
  const r = seeded(33);
  const shapes = [0, 1, 2].map(rockShape);
  const lists: Matrix4[][] = [[], [], []];
  const place = (x: number, z: number, s: number): void => {
    const y = Math.max(terrainHeight(x, z), -3.4);
    const k = Math.floor(r() * 3);
    m4.compose(new Vector3(x, y - s * 0.15, z), q.setFromAxisAngle(up, r() * 6.28), new Vector3(s * (0.8 + r() * 0.5), s * (0.7 + r() * 0.6), s * (0.8 + r() * 0.5)));
    lists[k].push(m4.clone());
    if (shoreDistance(x, z) > -0.4 && x > TOWN.x0 && x < TOWN.x1 && z > TOWN.z0 && z < TOWN.z1 && s > 0.5) c.world.post('rock', x, z, s * 0.85, s);
  };
  for (let i = 1; i < SHORE.length; i++) {
    const a = SHORE[i - 1];
    const b = SHORE[i];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const east = a.x > 100;
    const west = a.x < -125;
    if (!east && !west) continue;
    const nx = (b.z - a.z) / len;
    const nz = -(b.x - a.x) / len;
    for (let t = 0; t < len; t += east ? 1.6 : 9) {
      if (r() > (east ? 0.85 : 0.5)) continue;
      // Seaward of the line is +n here; most rocks sit in the surf, a few up on the land.
      const off = (r() - 0.62) * (east ? 7 : 6);
      const x = a.x + ((b.x - a.x) * t) / len - nx * off;
      const z = a.z + ((b.z - a.z) * t) / len - nz * off;
      if (Math.hypot(x - LIGHTHOUSE.x, z - LIGHTHOUSE.z) < 6) continue;
      const s = east ? 0.6 + Math.pow(r(), 2) * 2.6 : 0.3 + r() * 0.8;
      place(x, z, s);
      // Big boulders fallen to the foot of the cliffs, standing out of the water.
      if (east && r() < 0.35) {
        const out = 3 + r() * 5;
        place(x + nx * out, z + nz * out, 1.4 + r() * 1.8);
      }
    }
  }
  for (const [k, list] of lists.entries()) {
    const mesh = new InstancedMesh(shapes[k], material, list.length);
    list.forEach((mm, i) => mesh.setMatrixAt(i, mm));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    mesh.name = 'rocks';
    c.scene.add(mesh);
  }
}

/** Steel barriers on the seaward side of the coast road wherever the shore is close. */
function guardRails(c: TownBuild, m: CoastMaterials): void {
  const road = ROADS.find((r) => r.id === 'coast')!;
  const line = centreLine(road);
  const off = road.width / 2 + 1.1;
  const posts: Matrix4[] = [];
  let run: Vector3[] = [];
  const flush = (): void => {
    for (let i = 1; i < run.length; i++) {
      const [a, b] = [run[i - 1], run[i]];
      const len = a.distanceTo(b);
      const beamMesh = slab(0.08, 0.32, len + 0.05, m.steel, 0.02);
      beamMesh.position.copy(a).add(b).multiplyScalar(0.5);
      beamMesh.position.y += 0.62;
      beamMesh.lookAt(b.x, beamMesh.position.y + (b.y - a.y) / 2, b.z);
      c.fixed.add(beamMesh);
      c.world.box('guard rail', (a.x + b.x) / 2, (a.z + b.z) / 2, 0.15, len, { yaw: Math.atan2(b.x - a.x, b.z - a.z), y1: 0.8 });
    }
    run = [];
  };
  for (let i = 1; i < line.length - 1; i++) {
    const a = line[i - 1];
    const b = line[i + 1];
    const p = line[i];
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    const nx = (b.z - a.z) / l;
    const nz = -(b.x - a.x) / l;
    const sides = [1, -1].map((s) => ({ s, x: p.x + nx * off * s, z: p.z + nz * off * s }));
    const sea = sides.reduce((u, v) => (shoreDistance(u.x, u.z) < shoreDistance(v.x, v.z) ? u : v));
    const near = shoreDistance(sea.x, sea.z) < 24;
    const open = Math.hypot(sea.x - SPOTS.lighthouseCarPark.x, sea.z - SPOTS.lighthouseCarPark.z) < 15 || Math.hypot(sea.x - SPOTS.shelter.x, sea.z - SPOTS.shelter.z) < 9 || p.x < -100 || p.x > 98 && p.x < 118;
    if (!near || open || roadDistance(sea.x, sea.z) < 0.6) { flush(); continue; }
    const v = new Vector3(sea.x, landHeight(sea.x, sea.z), sea.z);
    run.push(v);
    if (run.length >= 3) { const last = run[run.length - 1]; flush(); run = [last]; }
    posts.push(new Matrix4().compose(new Vector3(v.x, v.y + 0.38, v.z), q.identity(), new Vector3(0.06, 0.76, 0.1)));
  }
  flush();
  const mesh = new InstancedMesh(slab(1, 1, 1, m.steel, 0.1).geometry, m.steel, posts.length);
  posts.forEach((p, i) => mesh.setMatrixAt(i, p));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  mesh.name = 'guard rail posts';
  c.scene.add(mesh);
}

/** The viewpoint lay-by: a bench looking back over the town and the sea, behind a low stone wall. */
async function layBy(c: TownBuild, m: CoastMaterials): Promise<void> {
  const { x, z } = SPOTS.viewpoint;
  await c.kit.put(c.fixed, 'painted_wooden_bench', x, groundAt(x, z - 1.3) + 0.01, z - 1.3, 0, { name: 'viewpoint bench' });
  c.world.box('viewpoint bench', x, z - 1.3, 1.2, 0.5, { y1: 0.9 });
  const r = seeded(8);
  for (let wx = x - 11; wx < x + 11; wx += 1.1) {
    const wz = z - 4.2 + Math.sin(wx * 0.3) * 0.3;
    const h = 0.7 + r() * 0.12;
    const stone = slab(1.15, h, 0.55, m.stone, 0.06);
    stone.rotation.y = (r() - 0.5) * 0.06;
    c.fixed.add(at(stone, wx, terrainHeight(wx, wz) + h / 2 - 0.1, wz));
  }
  c.world.box('lay-by wall', x, z - 4.2, 22, 0.7, { y1: 0.8 });
  // A post with an old brass plaque naming what can be seen.
  const post = slab(0.12, 1.0, 0.12, m.wood, 0.02);
  c.fixed.add(at(post, x + 2.2, groundAt(x + 2.2, z - 1) + 0.5, z - 1));
  const plaque = slab(0.5, 0.36, 0.04, m.steel, 0.01);
  plaque.rotation.x = -0.6;
  c.fixed.add(at(plaque, x + 2.2, groundAt(x + 2.2, z - 1) + 1.02, z - 0.98));
  c.world.post('plaque', x + 2.2, z - 1, 0.12, 1.1);
}

/** A glass bus shelter on the coast road, open toward the road, with a bench and a stop flag. */
function busShelter(c: TownBuild, m: CoastMaterials): void {
  const { x, z } = SPOTS.shelter;
  const cx = x + 1.3;
  const y = landHeight(cx, z);
  const g = new Group();
  const W = 3.4;
  const D = 1.5;
  const H = 2.4;
  // Built facing -x: the back wall to the east, open to the west.
  for (const [px, pz] of [[D / 2, -W / 2], [D / 2, W / 2], [-D / 2, -W / 2], [-D / 2, W / 2]]) g.add(at(slab(0.07, H, 0.07, m.iron, 0.01), px, H / 2, pz));
  const clear = new MeshStandardMaterial({ name: 'shelter glass', color: 0xcfdcde, roughness: 0.06, transparent: true, opacity: 0.22, depthWrite: false, envMapIntensity: 1.2 });
  const pane = (w: number, d: number, px: number, pz: number): void => { g.add(at(slab(w, H - 0.35, d, clear, 0.004), px, H / 2 + 0.05, pz)); };
  pane(0.02, W - 0.1, D / 2, 0);
  pane(D - 0.1, 0.02, 0, -W / 2);
  pane(D - 0.1, 0.02, 0, W / 2);
  g.add(at(slab(D + 0.3, 0.08, W + 0.3, m.iron, 0.02), 0, H + 0.04, 0));
  g.add(at(slab(0.4, 0.05, W - 0.4, m.wood, 0.01), D / 2 - 0.3, 0.46, 0));
  for (const pz of [-1, 1]) g.add(at(slab(0.05, 0.44, 0.05, m.iron, 0.01), D / 2 - 0.3, 0.22, pz));
  g.add(at(slab(D + 1.2, 0.06, W + 1.6, m.concrete, 0.01), -0.4, 0.0, 0));
  g.position.set(cx, y + 0.02, z);
  c.fixed.add(g);
  c.world.box('shelter back', cx + D / 2, z, 0.12, W, { y1: H, camera: true });
  for (const s of [-1, 1]) c.world.box('shelter side', cx, z + (s * W) / 2, D, 0.12, { y1: H });
  c.world.box('shelter bench', cx + D / 2 - 0.3, z, 0.42, W - 0.4, { y1: 0.5 });
  // The stop flag, at the road's edge just south of the shelter.
  const fx = x - 2.6;
  const fz = z + 2.6;
  c.fixed.add(at(slab(0.07, 2.6, 0.07, m.steel, 0.02), fx, landHeight(fx, fz) + 1.3, fz));
  const sign = slab(0.05, 0.42, 0.42, new MeshStandardMaterial({ name: 'bus sign', color: 0xc9382b, roughness: 0.45 }), 0.01);
  c.fixed.add(at(sign, fx, landHeight(fx, fz) + 2.45, fz));
  c.world.post('bus stop', fx, fz, 0.08, 2.7);
}
