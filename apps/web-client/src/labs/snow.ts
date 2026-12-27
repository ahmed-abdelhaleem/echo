import {
  BoxGeometry, Color, DirectionalLight, FogExp2, Group, HemisphereLight, Mesh, MeshStandardMaterial, PlaneGeometry, Scene, SphereGeometry, Vector3,
  type Object3D,
  type BufferGeometry, type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Owned, type Disposables } from '../open/dispose';
import { labCamera, type LabContext, type LabStart } from '../open/lab';
import { bankGeometry, Breath, capsGeometry, icicleGeometry, icicleMaterial, Snow, SnowFall, type CapPlace } from '../open/snow';
import { Trail, type Marker } from '../open/trail';
import type { Rect } from '../open/types';
import type { Actor } from '../places/place';
import type { Lamp } from '../places/town-build';
import { AIR, dome, HOURS, setAir, type HourLook } from '../places/town-sky-dome';
import { LAMPS, lampLitAll, loadLamps } from '../places/town-sky-lamps';
import type { Hour } from '../play/beats';
import { Timeline } from '../play/timeline';
import { actor } from '../world/build';
import { CollisionWorld } from '../world/collision';

/**
 * Snow lab: `/?lab=snow&hour=golden|noon|night|late`. A Gamla stan lane in December: plastered
 * fronts with snow on their black roofs, caps on the sills, icicles at the eaves, an arcade
 * with nothing under it, a cleared street with a grey bank at the kerb, a small park of deep
 * snow where someone walks a loop and leaves prints, lamps, falling snow and breath.
 * `&fall=0` stops the snowfall, `&churn=20` first builds and frees the snow twenty times and
 * reports what the graphics card holds before and after.
 */

// ---------------------------------------------------------------- shared by the ground labs

/** A sky, a sun with shadows and the lamps, for one hour, as a place's sky would set them. */
export interface LabWorld { scene: Scene; lamps: Lamp[]; hour: Hour; look: HourLook; finish(): void; update(now: number, camera: Vector3, focus: Vector3): void }

const LAMP_ON: Record<Hour, number> = { golden: 0, night: 1.35, late: 1.3 };

export function labWorld(c: LabContext, o: { area: Rect; light?: [number, number, number]; reach?: number; night?: number }): LabWorld {
  const hour = (['golden', 'night', 'late'].includes(c.params.get('hour') ?? '') ? c.params.get('hour') : 'golden') as Hour;
  const look: HourLook = { ...HOURS[hour], ...(o.light && hour === 'golden' ? { light: o.light, sun: o.light } : {}) };
  // `hour=noon`: the middle of a winter day, the sun at about 30 degrees from the same side, white light and a clear sky.
  if (c.params.get('hour') === 'noon') {
    const [lx, , lz] = look.light;
    const flat = Math.hypot(lx, lz) || 1;
    const sun: [number, number, number] = [(lx / flat) * 0.87, 0.5, (lz / flat) * 0.87];
    Object.assign(look, { light: sun, sun, lightColor: 0xfff0dc, lightPower: 5.4, zenith: 0x2c5fb4, horizon: 0xc4d3e6, glow: 0xfff2d8, glowStrength: 0.7, sky: 0x9cbbe6, ground: 0x8f7a62, fill: 1.0, fog: 0xc5d0dc, fogDensity: 0.0014, exposure: 1.12, sunDisc: undefined });
  }
  // Harbor's hours are set for dark asphalt and plaster. White ground returns three or four
  // times as much of the same light, so a snowy or sandy place needs a darker night sky light
  // than Harbor's for its lamps to show: `night` scales the sky and moon after dark.
  if (hour !== 'golden' && o.night) { look.fill *= o.night; look.lightPower *= o.night; look.camFill *= o.night; }
  setAir(look);
  const scene = new Scene();
  scene.fog = new FogExp2(look.fog, look.fogDensity);
  const sky = dome();
  scene.add(sky);
  const reach = o.reach ?? 40;
  const sun = new DirectionalLight(look.lightColor, look.lightPower);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 400 });
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.035;
  const cx = (o.area.x0 + o.area.x1) / 2;
  const cz = (o.area.z0 + o.area.z1) / 2;
  const dir = new Vector3(...look.light).normalize();
  sun.target.position.set(cx, 0, cz);
  sun.position.set(cx, 0, cz).addScaledVector(dir, 200);
  scene.add(sun, sun.target, new HemisphereLight(look.sky, look.ground, look.fill));
  const board = new DirectionalLight(look.camColor, look.camFill);
  scene.add(board, board.target);
  const lamps: Lamp[] = [];
  scene.onBeforeRender = () => { LAMPS.uLampOn.value = LAMP_ON[hour]; };
  scene.onAfterRender = () => { LAMPS.uLampOn.value = 0; };
  return {
    scene, lamps, hour, look,
    finish() {
      loadLamps(lamps, { x0: o.area.x0 - 10, x1: o.area.x1 + 10, z0: o.area.z0 - 10, z1: o.area.z1 + 10 });
      lampLitAll(scene);
      // Lit lanterns in the night picture: a small bright ball where each lamp is.
      if (hour !== 'golden') {
        const bulb = new MeshStandardMaterial({ color: 0x000000, emissive: 0xffd9a0, emissiveIntensity: 6 });
        const ball = new SphereGeometry(0.09, 10, 8);
        for (const l of lamps) { const m = new Mesh(ball, bulb); m.position.copy(l.at); scene.add(m); }
      }
      c.stage.show(scene, { exposure: look.exposure, bloom: 0.5, vignette: 0.3 }, 400);
      c.stage.sky(scene, [cx, 20, cz], 400);
    },
    update(now, camera, focus) {
      AIR.uTime.value = now;
      c.stage.renderer.toneMappingExposure = look.exposure;
      sky.position.copy(camera);
      board.position.set(camera.x, camera.y + 2.5, camera.z);
      board.target.position.copy(focus);
      board.target.updateMatrixWorld();
    },
  };
}

/** Someone walking a loop through `points` for ever, for prints and breath. */
export async function labWalker(c: LabContext, name: string, points: readonly [number, number][], ground: (x: number, z: number) => number, area: Rect): Promise<{ who: Actor; update(dt: number): void }> {
  const who = actor(name, await c.cast.person(name), new CollisionWorld({ ...area }), new Timeline());
  who.person.ground = ground;
  who.person.place(points[0][0], points[0][1], 0);
  let next = 1;
  return {
    who,
    update(dt) {
      const p = who.person.position;
      const [tx, tz] = points[next];
      const dx = tx - p.x;
      const dz = tz - p.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.8) next = (next + 1) % points.length;
      who.walker.steer(dx / Math.max(d, 1e-3), dz / Math.max(d, 1e-3), false, dt);
      who.hands.beforeBody(dt);
      who.person.update(dt);
      who.hands.afterBody(dt);
    },
  };
}

/**
 * For timing only (`&plain=1`): put back a plain material wherever the ground code patched one
 * (`tag` in its program key) and hide the given parts, so the same scene with and without the
 * system shows what it costs.
 */
export function plainify(scene: Scene, tags: readonly string[], hide: readonly (Object3D | null | undefined)[]): void {
  scene.traverse((o) => {
    const m = (o as Mesh).material as MeshStandardMaterial | undefined;
    if (!(o as Mesh).isMesh || !m || Array.isArray(m) || !m.isMeshStandardMaterial) return;
    const key = m.customProgramCacheKey();
    if (!tags.some((t) => key.includes(t))) return;
    (o as Mesh).material = new MeshStandardMaterial({ color: m.color, map: m.map, roughness: m.roughness, metalness: m.metalness });
  });
  for (const h of hide) if (h) h.visible = false;
}

/** Build and free something `n` times, drawing it once each time; how many geometries and textures it left. */
/** Hand a mesh the lab made itself to `own`, so a churn round frees it like the parts under test. */
export function owned<T extends Mesh>(own: Disposables, m: T): T {
  own.add({ dispose: () => { m.geometry.dispose(); for (const x of Array.isArray(m.material) ? m.material : [m.material]) (x as Material).dispose(); } });
  return m;
}

export function churn(c: LabContext, n: number, make: (own: Disposables, scene: Scene) => void): Record<string, number> {
  const memory = c.stage.renderer.info.memory;
  const once = (): void => {
    const own = new Owned();
    const scene = new Scene();
    make(own, scene);
    c.stage.renderer.render(scene, c.stage.camera);
    // Only what was handed to `own` is freed: anything the parts under test forget shows as growth.
    own.dispose();
  };
  // The first round uploads what three keeps for good (programs, the empty textures of a material's slots).
  once();
  const g0 = memory.geometries;
  const t0 = memory.textures;
  for (let i = 0; i < n; i++) once();
  return { churnRounds: n, churnGeometries: memory.geometries - g0, churnTextures: memory.textures - t0 };
}

// ---------------------------------------------------------------- the lane

const AREA: Rect = { x0: -30, x1: 30, z0: -40, z1: 40 };
/** The lane runs along z between fronts at x = -3.5 and 3.5; the park opens at its south end. */
const FRONT = 3.5;

const start: LabStart = async (c) => {
  const w = labWorld(c, { area: AREA, light: [0.03, 0.12, 0.99], night: 0.32 });
  const { scene } = w;
  const fixed = new Group();
  scene.add(fixed);
  const trail = new Trail(c.stage.renderer, c.own);
  const snow = new Snow({ stage: c.stage, own: c.own, kit: c.kit }, trail);
  await snow.ready;
  const ground = (x: number, z: number): number => (z > 14 && Math.abs(x) < 12 ? 0.04 : 0);

  // The street: cleared setts, grey and wet, snow only where it was missed.
  const setts = await c.kit.surface('cobblestone_square', { size: 1.6, color: 0x8d8a86 });
  const street = new Mesh(new PlaneGeometry(60, 30).rotateX(-Math.PI / 2).translate(0, 0, -1), snow.lying(setts, { cover: 0.12, drift: 0.5, dirt: 0.25, joints: 0.8 }));
  uvMetres(street.geometry, 1);
  street.receiveShadow = true;
  fixed.add(street);
  // The park: deep snow over the lawn, walked on.
  const park = new Mesh(new PlaneGeometry(24, 26, 48, 52).rotateX(-Math.PI / 2).translate(0, 0.04, 27), snow.material());
  park.receiveShadow = true;
  fixed.add(park);

  // Fronts in Gamla stan's colours, black roofs, windows lit from the afternoon on.
  const plaster = await c.kit.surface('painted_plaster_wall', { size: 3 });
  const roofing = await c.kit.surface('roof_slates_02', { size: 1.5, color: 0x3a3c40 });
  const roof = snow.lying(roofing, { cover: 0.95, drift: 0.35 });
  const lit = new MeshStandardMaterial({ color: 0x1b1612, emissive: 0xffb866, emissiveIntensity: w.hour === 'golden' ? 0.35 : 1.6, roughness: 0.2 });
  const frame = new MeshStandardMaterial({ color: 0xece6da, roughness: 0.6 });
  const tones = [0xc9973f, 0xd9b56a, 0xb5532d, 0x9e3b26, 0xe8ddc6, 0xc77b3a];
  const caps: CapPlace[] = [];
  const icicles: BufferGeometry[] = [];
  let z = -30;
  let n = 0;
  for (const side of [-1, 1]) {
    z = -30;
    while (z < 12) {
      const width = 6 + ((n * 37) % 5) * 0.6;
      const height = 12 + ((n * 53) % 4) * 1.4;
      const depth = 10;
      const tint = plaster.clone();
      tint.color = new Color(tones[n % tones.length]);
      const xMid = side * (FRONT + depth / 2);
      const body = new Mesh(new BoxGeometry(depth, height, width), tint);
      body.position.set(xMid, height / 2, z + width / 2);
      body.castShadow = body.receiveShadow = true;
      fixed.add(body);
      // A roof falling to the lane at 30 degrees, overhanging the front by 0.4 m.
      const pitch = Math.PI / 6;
      const run = depth / 2 + 0.4;
      const slope = run / Math.cos(pitch);
      const plane = new Mesh(new BoxGeometry(slope, 0.08, width + 0.2), roof);
      const ex = side * (FRONT - 0.4);
      const eave = height + 0.04;
      plane.position.set(ex + side * (run / 2), eave + Math.tan(pitch) * run / 2, z + width / 2);
      plane.rotation.z = side * pitch;
      plane.castShadow = plane.receiveShadow = true;
      fixed.add(plane);
      // Snow on the roof as a body of its own, thicker than paint, with a cornice over the eave.
      caps.push({ at: { x: ex + side * (run / 2), y: eave + Math.tan(pitch) * run / 2 + 0.05, z: z + width / 2 }, w: width - 0.3, d: slope - 0.2, depth: 0.16, lip: 0.08, yaw: side < 0 ? Math.PI / 2 : -Math.PI / 2, pitch, seed: n });
      icicles.push(icicleGeometry({ x: ex - side * 0.05, y: eave - 0.02, z: z + 0.3 }, { x: ex - side * 0.05, y: eave - 0.02, z: z + width - 0.3 }, { seed: n + 3, longest: 0.45 }));
      // Windows on four floors above the ground floor, each with its sill and the snow on it.
      for (let floor = 1; floor < 5; floor++) {
        for (let k = 0; k < 3; k++) {
          const wz = z + (width * (k + 0.5)) / 3;
          const wy = 1.2 + floor * 2.6;
          if (wy + 1.6 > height) continue;
          const pane = new Mesh(new BoxGeometry(0.05, 1.35, 0.85), lit);
          pane.position.set(side * (FRONT - 0.01), wy + 0.7, wz);
          fixed.add(pane);
          const sill = new Mesh(new BoxGeometry(0.22, 0.06, 1.05), frame);
          sill.position.set(side * (FRONT - 0.1), wy - 0.03, wz);
          sill.castShadow = true;
          fixed.add(sill);
          caps.push({ at: { x: side * (FRONT - 0.1), y: wy, z: wz }, w: 1.0, d: 0.2, depth: 0.06, yaw: Math.PI / 2, seed: n * 10 + k + floor });
          if (floor === 1 && (n + k) % 2 === 0) w.lamps.push({ at: new Vector3(side * (FRONT - 0.7), wy + 0.7, wz), color: 0xffb05a, power: 1.6, reach: 5 });
        }
      }
      // A bracket lantern on every second front.
      if (n % 2 === 0) w.lamps.push({ at: new Vector3(side * (FRONT - 0.8), 4.2, z + width / 2), color: 0xffc483, power: 16, reach: 11 });
      z += width;
      n++;
    }
  }
  // An arcade along the west front: snow must not lie under it.
  const arcade = new Mesh(new BoxGeometry(2.2, 0.3, 14), frame);
  arcade.position.set(-FRONT + 1.1, 3.4, -14);
  arcade.castShadow = true;
  fixed.add(arcade);
  caps.push({ at: { x: -FRONT + 1.1, y: 3.55, z: -14 }, w: 2.1, d: 13.8, depth: 0.12, seed: 99 });
  // A bench in the park with its cushion of snow.
  const bench = new Mesh(new BoxGeometry(1.8, 0.08, 0.5), await c.kit.surface('dark_wood', { size: 1 }));
  bench.position.set(-6, 0.46, 22);
  bench.castShadow = true;
  fixed.add(bench);
  caps.push({ at: { x: -6, y: 0.5, z: 22 }, w: 1.8, d: 0.5, depth: 0.08, seed: 7 });
  w.lamps.push({ at: new Vector3(4, 3.6, 18), color: 0xffc98a, power: 40, reach: 16 });
  w.lamps.push({ at: new Vector3(-8, 3.6, 30), color: 0xffc98a, power: 40, reach: 16 });
  for (const l of w.lamps.slice(-2)) {
    const post = new Mesh(new BoxGeometry(0.12, l.at.y, 0.12), new MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.5 }));
    post.position.set(l.at.x, l.at.y / 2, l.at.z);
    post.castShadow = true;
    fixed.add(post);
  }

  const snowSolid = snow.material();
  const capMesh = new Mesh(capsGeometry(caps), snowSolid);
  capMesh.castShadow = capMesh.receiveShadow = true;
  fixed.add(capMesh);
  // The plough's bank along both kerbs of the lane, grey with grit.
  const bank = snow.material({ dirt: 0.8, prints: 0 });
  for (const side of [-1, 1]) {
    const m = new Mesh(bankGeometry([{ x: side * (FRONT - 0.7), z: -28 }, { x: side * (FRONT - 0.6), z: -16 }, { x: side * (FRONT - 0.75), z: -2 }, { x: side * (FRONT - 0.6), z: 10 }], { seed: side + 3, height: 0.55, width: 1.1 }), bank);
    m.castShadow = m.receiveShadow = true;
    fixed.add(m);
  }
  const ice = new Mesh(mergeGeometries(icicles.filter((g) => g.getAttribute('position'))), icicleMaterial());
  fixed.add(ice);

  snow.mask(scene, [fixed], AREA, { top: 40, bottom: -5 });
  const fall = c.params.get('fall') === '0' ? null : new SnowFall({ stage: c.stage, own: c.own }, snow);
  if (fall) scene.add(fall.object);
  const breath = new Breath({ stage: c.stage, own: c.own });
  scene.add(breath.object);

  const walker = await labWalker(c, 'mara', [[-4, 18], [5, 20], [7, 30], [-2, 36], [-9, 30], [-8, 22]], ground, AREA);
  scene.add(walker.who.person.object);
  const plain = c.params.get('plain') === '1';
  if (plain) plainify(scene, ['snow:'], [fall?.object, breath.object]);
  w.finish();
  const fly = labCamera(c, [1.5, 1.7, 8], [0, 0.6, 22]);
  const churned = c.params.get('churn') ? churn(c, Number(c.params.get('churn')), (own, s) => {
    const t = new Trail(c.stage.renderer, own);
    const sn = new Snow({ stage: c.stage, own }, t);
    sn.mask(s, [], AREA);
    const f = new SnowFall({ stage: c.stage, own }, sn);
    const b = new Breath({ stage: c.stage, own });
    t.update(new Vector3());
    s.add(f.object, b.object, owned(own, new Mesh(capsGeometry(caps.slice(0, 20)), sn.material())), owned(own, new Mesh(new PlaneGeometry(4, 4), sn.lying(setts))));
  }) : {};

  let trailMs = 0;
  return {
    update(dt, now) {
      fly(dt);
      walker.update(dt);
      const cam = c.stage.camera.position;
      const t0 = performance.now();
      if (!plain) {
        trail.watch([walker.who.person as Marker], walker.who.person.position);
        trail.update(walker.who.person.position);
      }
      trailMs = performance.now() - t0;
      snow.setQuality(c.stage.quality);
      fall?.update(now, cam);
      breath.update(dt, now, cam, [walker.who.person]);
      w.update(now, cam, walker.who.person.position);
    },
    stats: () => ({ trailMs: +trailMs.toFixed(3), stamps: trail.drawn, puffs: breath.alive, ...churned }),
  };
};

/** Lay a plane's texture out in metres. */
function uvMetres(g: BufferGeometry, metres: number): void {
  g.computeBoundingBox();
  const b = g.boundingBox!;
  const p = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) - b.min.x) / metres, (p.getZ(i) - b.min.z) / metres);
}

export default start;
