import { Group, Vector3 } from 'three';
import { openBuild, openPlace } from '../../open/build';
import { Plumes, Sand, Streamers } from '../../open/sand';
import { Trail, type Marker } from '../../open/trail';
import { resetRoad } from '../../drive/road-state';
import { WaterBody } from '../../motion/wade';
import { unloadLamps } from '../town-sky-lamps';
import type { Actor, Motion, PlaceBuilder } from '../place';
import { banks } from './banks';
import { bathing } from './bathing';
import { basinWater } from './basins';
import { crops, leafMaterial } from './crops';
import { dressing, marketPastimes } from './dressing';
import { lakeside } from './lakeside';
import { nightLights } from './nightlights';
import { garden } from './garden';
import { landmarks } from './hotspots';
import { land, shaliRock } from './land';
import { Mason } from './mason';
import { palette } from './materials';
import { SIWA_PLAN } from './open-plan';
import { people } from './people';
import { DUNES, LAKE, PLAYER_CAR, SPOTS, inLake, inPool, onDunes, shoreX } from './plan';

type SiwaBeat = 'siwa-morning' | 'siwa-afternoon' | 'siwa-night';
import { campPrints, props } from './props';
import { shali } from './shali';
import { stock } from './shops';
import { LOOKS, siwaSky } from './sky';
import { town } from './town';
import { townsfolk } from './townsfolk';
import { waters } from './waters';
import { wheels } from './vehicles';

/**
 * Siwa (design 2): Omar's day in the oasis.
 *
 * For the moments: `place.scene.userData.siwa` is the `SiwaWorld` below: the Toyota and its
 * tyres, the irrigation basins and sluices, the camp fire, the water bodies and the crowd.
 */
export interface SiwaWorld {
  toyota: import('../../play/vehicle').Vehicle;
  bike: import('../../play/vehicle').Vehicle;
  /** Air let out of the Toyota's tyres at the dune gate: soft sand stops bogging it. */
  aired: { value: boolean };
  /** Fill a garden basin (0..3), 0..1 full. */
  fillBasin(i: number, full: number): void;
  /** The camp fire burning (always by night). */
  fire: { lit: boolean };
  crowd: import('../../open/crowd').Crowd;
  /** Every bench, chair and rim that can be sat on. */
  seats: import('../../open/seats').SeatBook;
  water: ReturnType<typeof waters>;
  /** Stand the Toyota somewhere, empty and still. */
  park(at: { x: number; z: number; yaw: number }): void;
  /** The stretch being played. */
  beat(): SiwaBeat;
}

export const buildSiwa: PlaceBuilder = async (c) => {
  const b = openBuild(c, SIWA_PLAN);
  const p = await palette(b);
  const m = new Mason(72);
  const trail = new Trail(c.stage.renderer, b.own, { size: 192 });
  const sand = new Sand(trail, DUNES.wind, { kit: c.kit });
  const ground = await land(b, p, m, sand);
  const pond = basinWater(b);
  // The works' flat in the shared sand's own salt: white, glittering, with the crew's prints in it.
  const saltFlat = sand.material({ kind: 'salt' });
  b.own.add(saltFlat);
  const water = waters(b, p, m, p.salt, pond.material, saltFlat);
  ground.lakeGround(water.lake);
  shali(b, p, m);
  shaliRock(m, p);
  const built0 = town(b, p, m);
  const stalls = stock(b, p, m, built0.shops);
  nightLights(b, p, m, built0.shops);
  const plants = garden(b, p, m, built0.houses);
  pond.trunks(plants.spots);
  crops(b, p, m, leafMaterial(b), plants.spots);
  const stuff = props(b, p, m);
  banks(b, p, m);
  const air = dressing(b, p, m);
  lakeside(b);
  const bath = bathing(b, p, m, () => state.me?.person ?? null);
  const folk = await people(b, m, p, [...stalls, ...marketPastimes()]);
  const cars = await wheels(b, folk.crowd);
  const many = await townsfolk(b, p, m, folk.wardrobe, [...stalls, ...marketPastimes()]);

  const built = new Group();
  built.name = 'siwa built';
  m.build(built, 'siwa');
  b.scene.add(built);

  // Sand off the crests and from spinning wheels.
  const ctx = { stage: c.stage, own: b.own };
  const streamers = new Streamers(ctx, DUNES.crests({ x0: -40, x1: 200, z0: 140, z1: 200 }, 3, 6), { wind: DUNES.wind, tone: 0xe2b27a, every: 9 });
  const plumes = new Plumes(ctx, { tone: 0xd9a86a });
  b.scene.add(streamers.object, plumes.object);

  // People may wade at the lake's edge but not walk out into it.
  b.world.limits.push((q) => !inLake(q.x, q.z) || q.x > shoreX(q.z) - LAKE.wadeTo || Math.abs(q.z - LAKE.causeway.z) < LAKE.causeway.width / 2);

  const above = siwaSky(b);
  const fire = { lit: false };
  const state = { printed: true, beat: 'siwa-morning' as SiwaBeat, motion: null as Motion | null, floats: null as WaterBody | null, me: null as Actor | null, exit: null as { enabled: boolean } | null };
  const world: SiwaWorld = {
    toyota: cars.toyota, bike: cars.bike, aired: cars.aired, fire, crowd: folk.crowd, seats: folk.seats, water, beat: () => state.beat, park: (at) => cars.park(at),
    fillBasin: (i, full) => {
      const sheet = water.basins[i];
      if (!sheet) return;
      sheet.visible = full > 0.01;
      // Ankle deep when full: the alfalfa stands out of it.
      sheet.position.y = -0.04 + 0.12 * Math.min(1, Math.max(0, full));
    },
  };
  b.scene.userData.siwa = world;
  const spinning = new Vector3();

  const place = await openPlace(b, {
    crowd: folk.crowd,
    vehicles: [cars.toyota, cars.bike],
    hotspots: [...landmarks(b, cars), bath.hotspot],
    motionFor: (who: Actor) => (who.name === SIWA_PLAN.playerName ? state.motion : null),
    seats: () => folk.seats.all.filter((s) => folk.seats.who(s.id)).map((s) => s.id),
    begin: (beat, stretch) => {
      state.beat = beat.id as SiwaBeat;
      above.set(state.beat);
      const look = LOOKS[state.beat];
      pond.sky(look.zenith, look.horizon, state.beat === 'siwa-night' ? 0.02 : state.beat === 'siwa-afternoon' ? 0.36 : 0.4);
      fire.lit = state.beat === 'siwa-night';
      // The camp's trodden footprints are pressed in once the trail has followed the player there.
      state.printed = state.beat !== 'siwa-night';
      folk.crowd.begin(beat.id, new Vector3(stretch.spawn.x, 0, stretch.spawn.z));
      many.set(beat.id);
      cars.traffic.begin(beat);
      cars.place(beat.id);
      bath.reset();
    },
    update: (dt, now, camera, focus) => {
      state.motion = state.floats?.update(dt) ?? null;
      // Brine holds him up; over standing depth the shared float stands him up by itself (buoyant).
      // "Take everyone home" is said at the Toyota's flank: only while the Toyota is there to take them.
      if (state.exit) state.exit.enabled = state.beat !== 'siwa-night' || Math.hypot(cars.toyota.position.x - PLAYER_CAR.night.x, cars.toyota.position.z - PLAYER_CAR.night.z) < 3;
      if (state.me) bath.update(state.me.person, !!state.motion);
      above.update(dt, now, camera, focus);
      folk.crowd.update(dt, now, camera, focus);
      many.update(dt, now, camera, focus);
      cars.update(dt, now, camera, focus);
      water.update(dt, now, camera);
      pond.update(now);
      const watched: Marker[] = [...folk.crowd.census().map((q) => q.person as Marker)];
      if (state.me) watched.push(state.me.person as Marker);
      trail.watch(watched, focus);
      // The Toyota's tyres print the sand and throw it up when they spin.
      const t = cars.toyota;
      if (onDunes(t.position.x, t.position.z) && Math.abs(t.speed) > 0.5) {
        spinning.set(t.position.x - Math.sin(t.yaw) * 1.6, t.position.y, t.position.z - Math.cos(t.yaw) * 1.6);
        for (const side of [-0.86, 0.86]) trail.stamp(spinning.x + Math.cos(t.yaw) * side, spinning.z - Math.sin(t.yaw) * side, 'wheel', t.yaw, 1);
        plumes.emit(spinning.x, SIWA_PLAN.ground(spinning.x, spinning.z) + 0.15, spinning.z, -Math.sin(t.yaw) * t.speed * 0.3, -Math.cos(t.yaw) * t.speed * 0.3, Math.min(1, Math.abs(t.speed) / 8), dt);
      }
      trail.update(focus);
      if (!state.printed && Math.hypot(focus.x - SPOTS.campFire.x, focus.z - SPOTS.campFire.z) < 40) {
        state.printed = true;
        for (const f of campPrints()) trail.stamp(f.x, f.z, 'foot', f.yaw, 0.75);
      }
      streamers.update(now, state.beat === 'siwa-night' ? 0.3 : 1);
      plumes.update(dt);
      stuff.fire.update(dt, now, fire.lit);
      // Oven smoke over the roofs all morning and a little at dusk; mist on the water in the morning only.
      air.update(now, state.beat === 'siwa-morning' ? 1 : state.beat === 'siwa-afternoon' ? 0.45 : 0, state.beat === 'siwa-morning' ? 1 : 0);
      plants.trees.update(camera);
    },
    reset: () => {
      state.floats?.release?.();
      state.motion = null;
      bath.reset();
      cars.reset();
      many.reset();
    },
    dispose: () => { above.dispose(); unloadLamps(); resetRoad(); },
  }) as Awaited<ReturnType<typeof openPlace>>;
  const me = place.actors[0];
  state.exit = place.exit;
  state.me = me;
  // The second salt pool holds you up: whoever goes in floats.
  state.floats = new WaterBody(me, water.pools, { buoyant: true });
  void inPool;
  return place;
};
