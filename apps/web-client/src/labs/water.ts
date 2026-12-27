import {
  BoxGeometry, Color, CylinderGeometry, type Material, DirectionalLight, FogExp2, HemisphereLight, Mesh, MeshStandardMaterial, PlaneGeometry, Scene,
  SphereGeometry, Vector3,
} from 'three';
import { Owned, undo, type Disposables } from '../open/dispose';
import type { LabContext, LabStart } from '../open/lab';
import { PALETTES, water, type Water, type WaterOptions } from '../open/water';
import { AIR, dome, HOURS, setAir, type HourLook } from '../places/town-sky-dome';
import type { Lamp } from '../places/town-build';
import { LAMPS, loadLamps, unloadLamps } from '../places/town-sky-lamps';
import type { Hour } from '../play/beats';

/**
 * Water on its own: `/?lab=water&mode=sea|still|flow[&hour=golden|night|late][&cycles=20][&off=1]`.
 *
 * - `sea`: a cross-section of Marsa Sadaf's beach after design 1.2: the beach falling to the
 *   water at x 94, the sand lagoon, the reef crest at x 158..178 and the drop-off past 182.
 * - `still`: Siwa's salt pools with their crust, and a patch of Stockholm's black water with floes.
 * - `flow`: irrigation channels running through mud.
 *
 * The view can be moved without reloading: `location.hash = 'eye=x,y,z&at=x,y,z&hour=night'`.
 * `cycles=n` builds and frees the water n times first and reports what the graphics card kept.
 * `off=1` builds the scene without the water, to time the water by difference.
 */

/** The afternoon at Marsa Sadaf (design 1.1): sun 18 degrees in the south-west, clear air. */
const REEF_AFTERNOON: HourLook = {
  ...HOURS.golden,
  zenith: 0x2a62ad, horizon: 0xb2cbe0, glow: 0xffd29a, glowStrength: 0.7,
  light: [-0.67, 0.31, 0.67], sun: [-0.67, 0.31, 0.67], lightColor: 0xffe2b8, lightPower: 5.2,
  sky: 0x9cc2ec, ground: 0xb09a78, fill: 1.15, fog: 0xb4c8d6, fogDensity: 0.0009, clouds: 0.18, exposure: 1.25,
};
const LOOKS: Record<Hour, HourLook> = { golden: REEF_AFTERNOON, night: HOURS.night, late: HOURS.late };

/** Height of the Marsa Sadaf bed and beach (design 1.2), with the crest's edge wandering a little along the shore. */
export function reefBed(x: number, z: number): number {
  const wander = Math.sin(z * 0.045) * 3 + Math.sin(z * 0.13 + 1.1) * 1.2;
  const ripple = Math.sin(x * 1.7 + Math.sin(z * 0.4) * 2) * 0.025;
  if (x < 30) return 1.6;
  if (x < 94) return 1.6 - ((x - 30) / 64) * 1.6;
  const lagoon = (k: number[][]): number => {
    for (let i = 0; i < k.length - 1; i++) if (x <= k[i + 1][0]) return k[i][1] + ((x - k[i][0]) / (k[i + 1][0] - k[i][0])) * (k[i + 1][1] - k[i][1]);
    return k[k.length - 1][1];
  };
  const crestIn = 158 + wander * 0.5;
  const crestOut = 178 + wander;
  if (x < crestIn - 6) return lagoon([[94, 0], [96, -0.4], [112, -0.8], [128, -1.2], [150, -1.8], [160, -1.8]]) + ripple;
  if (x < crestIn) return -1.8 + ((x - (crestIn - 6)) / 6) * 0.45 + ripple;
  if (x < crestOut) return -1.35 + Math.sin(z * 0.3 + x * 0.21) * 0.2;
  // The drop-off: a steep wall, then a slope on down into the blue.
  const wall = Math.min((x - crestOut) / 5, 1);
  return -1.5 - wall * 7.5 - Math.max(x - crestOut - 5, 0) * 0.18;
}

export interface Seascape { scene: Scene; water: Water | null; sun: DirectionalLight; setHour(h: Hour): void; update(dt: number, now: number): void }

/** Sky, sun and the chosen water, ready for a lab to show. */
export type LabMode = 'sea' | 'still' | 'flow' | 'ice';

export async function seascape(c: Pick<LabContext, 'stage' | 'kit'>, mode: LabMode, own: Disposables, withWater = true): Promise<Seascape> {
  const scene = new Scene();
  scene.fog = new FogExp2(0xffffff, 0.002);
  // The dome and the sun's shadow map are not swept with the place: free them with it.
  const sky = dome();
  own.add(sky.geometry);
  own.add(sky.material as Material);
  scene.add(sky);
  const sun = new DirectionalLight(0xffffff, 1);
  own.add(undo(() => sun.shadow.dispose()));
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 300 });
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.04;
  const fill = new HemisphereLight(0xffffff, 0x000000, 1);
  scene.add(sun, sun.target, fill);
  // sand_03 is a dull grey-brown photo: keep its grain, lift its colour toward pale gold.
  // Red Sea coral sand is pale cream, brighter than the photo: a colour above 1 lifts it.
  const sand = await c.kit.surface('sand_03', { size: 2.2, color: new Color(1.5, 1.42, 1.22), grey: true, env: 0.2 });
  const mud = mode === 'flow' ? await c.kit.surface('mud_cracked_dry_03', { size: 1.6, color: 0xa08060, env: 0.2 }) : await c.kit.surface('mud_cracked_dry_03', { size: 3, color: 0xfbfaf6, grey: true, env: 0.2 } as Parameters<typeof c.kit.surface>[1]);
  const options = layout(mode, sand, mud, c.stage, own);
  if (options.floes) options.floes.material = await c.kit.surface('snow_02', { size: 1.5, color: 0xffffff, env: 0.4 });
  const made = withWater ? water(options) : null;
  if (made) scene.add(made.group);
  // Land round the water, so a look inland finds ground rather than sky.
  const ground = own.add(new MeshStandardMaterial({ color: mode === 'sea' ? 0xd9c49c : 0xb9a07a, roughness: 1 }));
  const { x0, x1, z0, z1 } = options.area;
  const edgeY = options.level - options.depth(x0, z0) - 0.02;
  const far = 1200;
  // Four planes round the area, none over it.
  for (const [cx, cz, w, d] of [[x0 - far / 2, (z0 + z1) / 2, far, z1 - z0 + far * 2], [x1 + far / 2, (z0 + z1) / 2, far, z1 - z0 + far * 2], [(x0 + x1) / 2, z0 - far / 2, x1 - x0, far], [(x0 + x1) / 2, z1 + far / 2, x1 - x0, far]]) {
    // East of the sea is more sea: no land there.
    if (mode === 'sea' && cx > x1) continue;
    const land = new Mesh(own.add(new PlaneGeometry(w, d).rotateX(-Math.PI / 2)), ground);
    land.position.set(cx, mode === 'sea' ? (cz === (z0 + z1) / 2 ? edgeY : -60) : edgeY, cz);
    land.receiveShadow = true;
    scene.add(land);
  }
  let lampOn = (_h: Hour): void => {};
  if (mode === 'ice') {
    // Granite quay walls along both shores.
    // Below the water line the wall is seen through the water, so it is drawn through `under`.
    const stone = made ? made.under(own.add(new MeshStandardMaterial({ color: 0x6d6a66, roughness: 0.9 }))) : own.add(new MeshStandardMaterial({ color: 0x6d6a66, roughness: 0.9 }));
    for (const z of [-140.5, -99.5]) {
      const wall = new Mesh(own.add(new BoxGeometry(400, 9.2, 1)), stone);
      wall.position.set(0, -3.4, z);
      wall.receiveShadow = true;
      scene.add(wall);
    }
    // Iron lamp posts along both quays, every 18 m, so the night water has lamps to mirror.
    const lamps: Lamp[] = [];
    const post = own.add(new CylinderGeometry(0.06, 0.09, 4.4, 8).translate(0, 2.2, 0));
    const ball = own.add(new SphereGeometry(0.16, 12, 8));
    const iron = own.add(new MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.6, metalness: 0.6 }));
    const bulb = own.add(new MeshStandardMaterial({ color: 0x000000, emissive: 0xffc98a, emissiveIntensity: 0 }));
    for (const z of [-141.2, -98.8]) for (let x = -72; x <= 72; x += 18) {
      const at = new Vector3(x + (z > -120 ? 9 : 0), 5.75, z);
      lamps.push({ at, color: 0xffc98a, power: 14, reach: 12 });
      const p = new Mesh(post, iron);
      p.position.set(at.x, 1.2, z);
      const b = new Mesh(ball, bulb);
      b.position.copy(at);
      scene.add(p, b);
    }
    loadLamps(lamps, { x0: options.area.x0 - 10, x1: options.area.x1 + 10, z0: options.area.z0 - 10, z1: options.area.z1 + 10 });
    own.add(undo(() => { unloadLamps(); LAMPS.uLampOn.value = 0; }));
    lampOn = (h) => { LAMPS.uLampOn.value = h === 'golden' ? 0 : 1.3; bulb.emissiveIntensity = h === 'golden' ? 0 : 6; };
  }
  if (!made) {
    // Without the water, its bed still has to be there for the time to be a fair difference.
    const bed = new Mesh(own.add(new PlaneGeometry(x1 - x0, z1 - z0, 64, 64).rotateX(-Math.PI / 2)), sand);
    bed.position.set((x0 + x1) / 2, -1, (z0 + z1) / 2);
    scene.add(bed);
  }
  const setHour = (h: Hour): void => {
    const look = LOOKS[h];
    setAir(look);
    lampOn(h);
    sun.color.set(look.lightColor);
    sun.intensity = look.lightPower;
    fill.color.set(look.sky);
    fill.groundColor.set(look.ground);
    fill.intensity = look.fill;
    (scene.fog as FogExp2).color.set(look.fog);
    (scene.fog as FogExp2).density = look.fogDensity;
    c.stage.renderer.toneMappingExposure = look.exposure;
    c.stage.sky(scene, [options.area.x0 + 40, 20, (options.area.z0 + options.area.z1) / 2], 600);
  };
  const update = (dt: number, now: number): void => {
    AIR.uTime.value = now;
    const cam = c.stage.camera.position;
    const dir = AIR.uLight.value;
    sun.target.position.set(cam.x, 0, cam.z);
    sun.position.set(cam.x + dir.x * 150, dir.y * 150, cam.z + dir.z * 150);
    sun.target.updateMatrixWorld();
    made?.update(dt, now, cam);
  };
  return { scene, water: made, sun, setHour, update };
}

/** The water of each mode, and what it lies in. */
function layout(mode: LabMode, sand: MeshStandardMaterial, salt: MeshStandardMaterial, stage: LabContext['stage'], own: Disposables): WaterOptions {
  const quality = (): typeof stage.quality => stage.quality;
  if (mode === 'sea') {
    return {
      mode, level: 0, depth: (x, z) => -reefBed(x, z), area: { x0: 20, x1: 320, z0: -80, z1: 320 }, palette: PALETTES.reef,
      swell: { height: 0.35, length: 26, toward: [-1, 0.25] }, alwaysSwim: (x) => x >= 158 && x <= 182, own, quality,
      bed: { material: sand, cell: 0.8 },
    };
  }
  if (mode === 'ice') {
    // Strömmen in December (design 3.2): deep black water between stone quays 1.2 m high, broken ice drifting east.
    return {
      mode: 'still', level: 0, area: { x0: -80, x1: 80, z0: -140, z1: -100 }, palette: PALETTES.winter, own, quality,
      depth: (_x, z) => (z > -139 && z < -101 ? 6 : -1.2),
      floes: { material: undefined, count: 320, size: [0.25, 5.5], current: [0.06, 0.004], seed: 5 },
    };
  }
  if (mode === 'still') {
    // Three pools side by side, cut into the salt flat 0.5 m deep with sloping sides, and black
    // water beyond them. The pools' brine stands at -0.4, as the lake's does (design 2.2).
    const pool = (x: number, z: number, cx: number): number => {
      const dx = Math.abs(x - cx) - 9;
      const dz = Math.abs(z - 118) - 14;
      const out = Math.max(dx, dz);
      return out < 0 ? Math.min(0.55, -out * 0.35) : -Math.min(out * 0.4, 0.25);
    };
    return {
      mode, level: -0.4, area: { x0: -130, x1: -60, z0: 96, z1: 140 }, palette: PALETTES.salt, own, quality, crust: 0.3,
      depth: (x, z) => Math.max(pool(x, z, -112), pool(x, z, -91), pool(x, z, -70)) + Math.sin(x * 2.3) * Math.sin(z * 1.9) * 0.01,
      bed: { material: salt, cell: 0.35 },
    };
  }
  const channels = [
    { width: 0.7, speed: 0.6, points: [{ x: 100, z: 30, y: 0 }, { x: 104, z: 34, y: 0 }, { x: 104, z: 60, y: 0 }, { x: 112, z: 66, y: 0 }, { x: 140, z: 66, y: 0 }] },
    { width: 0.5, speed: 0.45, points: [{ x: 104, z: 46, y: 0 }, { x: 128, z: 46, y: 0 }, { x: 128, z: 84, y: 0 }] },
  ];
  // A groove under each channel, 0.22 m of water, its banks rising to the field 0.15 m above the water.
  const groove = (x: number, z: number): number => {
    let best = -0.15;
    for (const ch of channels) for (let i = 0; i < ch.points.length - 1; i++) {
      const a = ch.points[i];
      const b = ch.points[i + 1];
      const [dx, dz] = [b.x - a.x, b.z - a.z];
      const k = Math.min(Math.max(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0), 1);
      const d = Math.hypot(x - a.x - dx * k, z - a.z - dz * k) - ch.width / 2;
      best = Math.max(best, d < 0 ? 0.22 : 0.22 - Math.min(d / 0.18, 1) * 0.37);
    }
    return best;
  };
  return { mode, level: 0, depth: groove, area: { x0: 94, x1: 146, z0: 24, z1: 90 }, palette: PALETTES.channel, own, quality, channels, bed: { material: salt, cell: 0.2 } };
}

/** The view and hour from `location.hash`, so a tool can move the camera without a reload. */
export function hashView(fallback: { eye: [number, number, number]; at: [number, number, number] }): { eye: Vector3; at: Vector3; hour: Hour; key: string } {
  const h = new URLSearchParams(location.hash.slice(1));
  const read = (k: string, d: [number, number, number]): Vector3 => {
    const v = (h.get(k) ?? '').split(',').map(Number);
    return v.length === 3 && v.every(Number.isFinite) ? new Vector3(v[0], v[1], v[2]) : new Vector3(...d);
  };
  const hour = (['golden', 'night', 'late'] as const).find((x) => x === h.get('hour')) ?? 'golden';
  return { eye: read('eye', fallback.eye), at: read('at', fallback.at), hour, key: location.hash };
}

/** Build and free the water `n` times and say what the graphics card kept (architecture 9.2). */
export async function cycles(c: Pick<LabContext, 'stage' | 'kit'>, mode: LabMode, n: number, add?: (s: Seascape, own: Owned) => void): Promise<Record<string, number>> {
  const memory = c.stage.renderer.info.memory;
  const once = async (): Promise<void> => {
    const own = new Owned();
    const s = await seascape(c, mode, own);
    // Whatever else is to be counted with the water (the reef lab adds the reef).
    add?.(s, own);
    c.stage.show(s.scene, {}, 400);
    s.setHour('golden');
    c.stage.camera.position.set(140, -0.6, 120);
    c.stage.camera.lookAt(170, -2, 125);
    s.update(1 / 60, 0);
    for (let i = 0; i < 2; i++) c.stage.render(1 / 60);
    c.stage.clear();
    c.stage.disposeSky(s.scene);
    own.dispose();
    c.stage.render(1 / 60);
  };
  // The first round uploads what the picture passes keep for good; count from after it.
  await once();
  const start = { geometries: memory.geometries, textures: memory.textures };
  let worst = { geometries: 0, textures: 0 };
  for (let i = 0; i < n; i++) {
    await once();
    worst = { geometries: Math.max(worst.geometries, memory.geometries - start.geometries), textures: Math.max(worst.textures, memory.textures - start.textures) };
  }
  return { cycles: n, startGeometries: start.geometries, startTextures: start.textures, endGeometries: memory.geometries, endTextures: memory.textures, worstExtraGeometries: worst.geometries, worstExtraTextures: worst.textures };
}

const VIEWS = {
  sea: { eye: [70, 3.2, 112], at: [200, 0, 122] },
  still: { eye: [-98, 2.2, 146], at: [-92, -0.4, 118] },
  flow: { eye: [96, 2.2, 26], at: [106, 0, 44] },
  ice: { eye: [0, 3, -94], at: [10, 0, -120] },
} as const;

const start: LabStart = async (c) => {
  const mode = (['sea', 'still', 'flow', 'ice'] as const).find((m) => m === c.params.get('mode')) ?? 'sea';
  const n = Number(c.params.get('cycles') ?? 0);
  const kept = n > 0 ? await cycles(c, mode, n) : {};
  const s = await seascape(c, mode, c.own, c.params.get('off') !== '1');
  c.stage.show(s.scene, { exposure: 1, bloom: 0.35, vignette: 0.25 }, 600);
  let key = '-';
  let hour: Hour | null = null;
  let t = 0;
  return {
    update(dt, now) {
      const v = hashView(VIEWS[mode] as unknown as { eye: [number, number, number]; at: [number, number, number] });
      if (v.key !== key) {
        key = v.key;
        c.stage.camera.position.copy(v.eye);
        c.stage.camera.lookAt(v.at);
        if (v.hour !== hour) { hour = v.hour; s.setHour(hour); }
      }
      const t0 = performance.now();
      s.update(dt, now);
      t = performance.now() - t0;
    },
    stats: () => ({ ...kept, updateMs: +t.toFixed(3), under: s.water?.view.under ? 1 : 0, below: +(s.water?.view.below ?? 0).toFixed(2) }),
  };
};

export default start;
