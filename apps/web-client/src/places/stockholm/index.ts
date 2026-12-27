import { Vector3, type Group } from 'three';
import type { Person } from '../../character/person';
import { resetRoad } from '../../drive/road-state';
import type { Traffic } from '../../drive/traffic';
import { IceBody } from '../../motion/skate';
import type { MarkKind as MotionMark, Marks } from '../../motion/types';
import { openBuild, openPlace } from '../../open/build';
import { Wardrobe, type Dressed, type Outfit } from '../../open/clothing';
import { Breath, Snow, SnowFall } from '../../open/snow';
import { Trail, type Marker } from '../../open/trail';
import { PALETTES, water, type Water } from '../../open/water';
import { storyState } from '../../stories/stockholm/state';
import { unloadLamps } from '../town-sky-lamps';
import type { Actor, Motion, Place, PlaceBuilder } from '../place';
import { Barrels } from './fires';
import { buildFronts } from './fronts';
import { buildFarLights, buildTownGlow } from './glows';
import { stockholmFolk } from './townsfolk';
import type { Extras } from '../../open/extras';
import { buildGround } from './ground';
import { buildLandmarks } from './landmarks';
import { buildLights } from './lights';
import { buildMarket } from './market';
import { palette } from './materials';
import { buildPeople } from './people';
import { AREA, behindHouses, belowRoofs, depth, LANES, SPOTS, SQUARE, stockholmPlan } from './plan';
import { buildProps, eveningFerry, FERRY_LOOPS } from './props';
import { buildRink, Cull, type Rink } from './rink';
import { stockholmSky, type StretchId } from './sky';
import { buildTraffic } from './traffic';

/**
 * Gamla stan on the shortest day (design section 3): Saga's day. Every coordinate is in
 * `plan.ts`; each part of the world has its own file.
 */

/** What the stories may reach for in a built Gamla stan. */
export interface StockholmWorld {
  sea: Water;
  rink: Rink;
  /** Aunt Lena's shutter: `.children[0].rotation.x` from 0 (shut) to -1.3 (up). */
  auntShutter: Group;
  /** How much snow is falling now, 0..1; a story may change it. */
  snowfall(amount?: number): number;
  /** Dress Saga (her stretch's clothes are put on in `begin`). */
  dress(outfit: Outfit): Promise<Dressed | null>;
  /** Dress anybody else from the place's own wardrobe (the stories' people), freed with the place. */
  wear(person: Person, outfit: Outfit): Promise<Dressed | null>;
}

/** The world handles of a Gamla stan place, or null for any other place. */
export const stockholmWorld = (place: Place): StockholmWorld | null => (place as Place & { stockholm?: StockholmWorld }).stockholm ?? null;

/** What Saga wears (design 3.1): a long coat, a knitted hat and scarf, mittens. */
const OUTFIT: Outfit = { wear: ['coat', 'scarf', 'bobble-beanie', 'mittens'], colour: { coat: 0x2f3a4a, scarf: 0xc8372d, 'bobble-beanie': 0xe8e0d0, mittens: 0xc8372d } };
/** Snow from the second stretch on (design 3.1): none at noon, it starts in the blue hour, steady at night. */
const SNOWFALL: Record<StretchId, number> = { 'sth-day': 0, 'sth-blue': 0.6, 'sth-night': 1 };

export const buildStockholm: PlaceBuilder = async (c) => {
  const plan = stockholmPlan();
  const b = openBuild(c, plan);
  const { own, scene } = b;

  // ---- materials, snow and the trail map first
  const trail = new Trail(c.stage.renderer, own, { size: 64 });
  const snow = new Snow({ stage: c.stage, own }, trail);
  const pal = await palette(b, snow);

  // ---- the town, the ground, the water
  const town = buildFronts(b, pal);
  await buildGround(b, pal, snow);
  const sea = water({
    mode: 'still', level: 0, depth, area: { x0: -380, x1: 380, z0: -300, z1: 300 }, palette: PALETTES.winter, own, quality: () => c.stage.quality,
    floes: { count: 420, size: [0.6, 7], current: [0.05, 0.02], seed: 11 },
  });
  scene.add(sea.group);

  // ---- everything else in one batch: landmarks, market, rink, lamps, props
  const things = pal.batch();
  buildLandmarks(b, things);
  const market = buildMarket(b, things, pal);
  const rink = buildRink(b, things, trail);
  buildLights(b, things, town.fronts);
  const props = buildProps(b, things);
  const ferry = eveningFerry(b, pal.separate());
  const ferryWest = eveningFerry(b, pal.separate(), FERRY_LOOPS.west);
  const barrels = new Barrels(b, [...market.barrels, SPOTS.rinkBarrel, SPOTS.rinkEdgeBarrel]);
  things.finish(b);
  // One mesh per square and material for the whole fixed town.
  pal.flush(b);

  // ---- light (after every lamp is listed), weather; the lamps as seen from far off at night
  buildFarLights(b, b.lamps);
  buildTownGlow(b, [...LANES, { rect: SQUARE }]);
  const above = stockholmSky(b);
  const fall = new SnowFall({ stage: c.stage, own }, snow, { count: 12000, size: 0.03, box: 26, height: 14 });
  const breath = new Breath({ stage: c.stage, own });
  fall.amount = 0;
  scene.add(fall.object, breath.object);
  snow.mask(scene, [b.fixed], AREA);

  // ---- people and cars
  const { crowd, seats } = await buildPeople(b, { fronts: town.fronts, benches: market.benches, barrels: market.barrels });
  let cars: Traffic | null = null;
  try { cars = await buildTraffic(b, crowd); } catch (e) { console.warn(`stockholm: no traffic (${String(e).slice(0, 160)})`); }

  // ---- marks on snow and ice
  const kinds: Record<MotionMark, 'blade' | 'foot'> = { blade: 'blade', scrape: 'blade', fall: 'foot', sit: 'foot' };
  const marks: Marks = (x, z, k, dir) => trail.stamp(x, z, kinds[k], dir);
  void rink.skaters.load(marks);

  const cull = new Cull();
  const wardrobe = new Wardrobe(c.kit, own);
  let folk: Extras | null = null;
  try { folk = await stockholmFolk(b, wardrobe); } catch (e) { console.warn(`stockholm: no extras (${String(e).slice(0, 160)})`); }
  const state = {
    key: 'sth-day' as StretchId, motion: null as Motion | null, skates: null as IceBody | null, me: null as Actor | null,
    dressed: null as Dressed | null, dressing: 0, place: null as Place | null,
  };
  const world: StockholmWorld = {
    sea, rink, auntShutter: market.auntShutter,
    snowfall: (amount) => { if (amount !== undefined) fall.amount = amount; return fall.amount; },
    wear: async (person, outfit) => { try { return await wardrobe.dress(person, outfit); } catch { return null; } },
    dress: async (outfit) => {
      const ticket = ++state.dressing;
      if (!state.me) return null;
      const made = await wardrobe.dress(state.me.person, outfit);
      if (ticket !== state.dressing) { made.remove(); return null; }
      state.dressed?.remove();
      state.dressed = made;
      return made;
    },
  };
  const clearStory = (): void => {
    if (!state.place) return;
    const s = storyState(state.place);
    s.skates.on = false;
    s.ride = null;
    s.seated = false;
  };

  const place = await openPlace(b, {
    crowd,
    motionFor: (who) => (who.name === plan.playerName ? state.motion : null),
    seats: () => seats.all.filter((s) => seats.who(s.id)).map((s) => s.id),
    begin: (beat, stretch) => {
      state.key = beat.id as StretchId;
      above.set(state.key);
      fall.amount = SNOWFALL[state.key] ?? 0;
      crowd.begin(beat.id, new Vector3(stretch.spawn.x, 0, stretch.spawn.z));
      cars?.begin(beat);
      rink.skaters.begin(beat.id);
      folk?.set(beat.id);
      market.auntShutter.children[0].rotation.x = 0;
      state.skates?.release();
      state.motion = null;
      clearStory();
    },
    update: (dt, now, camera, focus) => {
      const me = state.me!;
      // Motion first: a story's ride, then the ice while her skates are on.
      const st = state.place ? storyState(state.place) : null;
      if (st?.ride) state.motion = st.ride;
      else if (st?.seated) state.motion = null;
      else if (st?.skates.on && state.skates) {
        // The skates the story laced on decide how high her soles stand over the ice.
        state.skates.skate.options.blade = st.skates.lift;
        state.motion = state.skates.update(dt);
      }
      else { if (state.skates?.motion) state.skates.release(); state.motion = null; }
      above.update(dt, now, camera, focus);
      crowd.update(dt, now, camera, focus);
      folk?.update(dt, now, camera, me.person.position);
      cars?.update(dt, now, camera);
      const people = crowd.census().map((p) => p.person);
      // People are never culled by the renderer (their bounds are the bind pose's), so whoever
      // the crowd draws behind the camera costs as much as those in front. Hide them here: out
      // of the picture by more than a body and its shadow. The crowd shows them again itself.
      cull.update(c.stage.camera, state.key === 'sth-day' ? 12 : 3.5);
      const eye = c.stage.camera.position;
      const low = belowRoofs(eye.x, eye.y, eye.z);
      for (const p of people) {
        if (p.object.visible && (!cull.sees(p.position) || (low && behindHouses(eye.x, eye.z, p.position.x, p.position.z)))) p.object.visible = false;
      }
      rink.skaters.update(dt, c.stage.camera, [me.person.position], cull);
      barrels.update(now, c.stage.camera, (p) => cull.sees(p), state.key !== 'sth-day');
      trail.watch([me.person as Marker, ...people.map((p) => p as Marker)], focus);
      trail.update(focus);
      props.trees.update(camera);
      ferry.update(now, state.key !== 'sth-day');
      ferryWest.update(now, state.key !== 'sth-day');
      sea.update(dt, now, camera);
      snow.setQuality(c.stage.quality);
      fall.update(now, camera);
      // Walking, she would walk through her own breath, and from behind it hangs on her coat like a
      // stain: hers shows when she stands or strolls slowly.
      breath.update(dt, now, camera, me.person.speed < 0.7 ? [me.person, ...people] : people);
    },
    reset: () => {
      state.skates?.release();
      state.motion = null;
      clearStory();
      crowd.reset(state.me?.person.position ?? null);
      folk?.reset();
      cars?.reset();
    },
    dispose: () => {
      state.dressed?.remove();
      above.dispose();
      unloadLamps();
      resetRoad();
    },
  });
  const me = place.actors[0];
  state.me = me;
  state.place = place;
  // The blade's height is read when skating begins; the story sets it when she laces up.
  const st = storyState(place);
  state.skates = new IceBody(me, {
    ...rink.ice,
    someoneAt: (x, z, r) => rink.skaters.around().some((p) => Math.hypot(p.x - x, p.z - z) < r),
  }, { blade: st.skates.lift, marks });
  await world.dress(OUTFIT).catch(() => null);
  return Object.assign(place, { stockholm: world });
};
