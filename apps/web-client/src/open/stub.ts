import { Color, DirectionalLight, HemisphereLight, Mesh, PlaneGeometry, Vector3, type Scene } from 'three';
import type { CastName, Place, PlaceContext, PlaceId } from '../places/place';
import { JOURNEYS, type BeatId, type JourneyId } from '../play/beats';
import { STORY } from '../story/text';
import { sheetFrom } from '../ui/map-sheet';
import type { Surface } from '../world/kit';
import { openBuild, openPlace, type OpenPlan, type Stretch } from './build';

/** What tells one placeholder place from another. */
export interface StubOptions {
  journey: JourneyId;
  /** "Siwa": for the map's name and its title. */
  name: string;
  playerName: CastName;
  playerBody: CastName;
  ground: Surface;
  sky: number;
  sun: number;
}

/**
 * A placeholder open place: 40 m of flat ground under a plain sky, a spawn and a way on for
 * each stretch of its journey. It is built the way a real one is (`openBuild`, then
 * `openPlace`), so the engine, the tools and the labs have something true to run against
 * until the place's own builder replaces the file that calls this.
 */
export async function stubPlace(c: PlaceContext, o: StubOptions): Promise<Place> {
  const journey = JOURNEYS[o.journey];
  const id = journey.beats[0].place as PlaceId;
  const half = 20;
  const area = { x0: -half, x1: half, z0: -half, z1: half };
  // Each stretch starts a little further round, so it can be seen that the beat was understood.
  const stretches: Partial<Record<BeatId, Stretch>> = {};
  journey.beats.forEach((beat, i) => {
    const yaw = (i * Math.PI * 2) / journey.beats.length;
    const [sx, sz] = [Math.sin(yaw), Math.cos(yaw)];
    stretches[beat.id] = {
      spawn: { x: -sx * 4, z: -sz * 4, yaw },
      view: { yaw, pitch: 0.16 },
      opening: { from: new Vector3(-sx * 16, 6, -sz * 16), to: new Vector3(-sx * 10, 3, -sz * 10), target: new Vector3(0, 1.2, 0), fov: 44 },
      exit: { prompt: STORY[beat.id].next, at: new Vector3(sx * 12, 1.2, sz * 12), stand: { x: sx * 11, z: sz * 11, yaw }, reach: 2 },
    };
  });
  const plan: OpenPlan = {
    id, area, ground: () => 0, onRoad: () => false, surface: () => 'gravel', roads: [], parked: [],
    tour: [{ x: 0, z: -8, yaw: 0 }, { x: 8, z: 0, yaw: -Math.PI / 2 }, { x: -8, z: 8, yaw: Math.PI * 0.75 }],
    map: sheetFrom({
      name: `Map of ${o.name}`, area: { x0: -half - 10, x1: half + 10, z0: -half - 10, z1: half + 10 },
      title: { text: o.name, x: 0, z: half + 5 },
      washes: [{ shape: area, fill: '#3a342c', edge: '#e9dfcc55', texture: 'dots' }],
      roads: [],
      where: { roads: [], areas: [{ shape: area, phrase: 'on the open ground' }], nowhere: 'at the edge of the ground' },
    }),
    playerName: o.playerName, playerBody: o.playerBody, stretches,
    look: { exposure: 1, bloom: 0.4, vignette: 0.3 }, far: 300, seed: 1,
  };
  const b = openBuild(c, plan);
  plainSky(b.scene, { sky: o.sky, sun: o.sun });

  const ground = new Mesh(new PlaneGeometry(half * 2, half * 2).rotateX(-Math.PI / 2), await c.kit.surface(o.ground, { size: 2.5 }));
  // Texture sizes are in metres: one repeat of the map per metre of ground.
  const uv = ground.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * half * 2, uv.getY(i) * half * 2);
  ground.receiveShadow = true;
  ground.name = 'ground';
  b.fixed.add(ground);
  return openPlace(b);
}

/** A plain sky for a lab or a placeholder: a background colour, a sun that casts shadows over `reach` metres round the origin, and sky light. */
export function plainSky(scene: Scene, o: { sky: number; sun: number; reach?: number; from?: [number, number, number] }): DirectionalLight {
  const reach = o.reach ?? 26;
  scene.background = new Color(o.sky);
  const sun = new DirectionalLight(o.sun, 3.2);
  sun.position.set(...(o.from ?? [14, 22, 10]));
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: reach * 3 + 20 });
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, new HemisphereLight(o.sky, 0x8a7a66, 1.5));
  return sun;
}
