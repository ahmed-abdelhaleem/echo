import { Vector3 } from 'three';
import { bicycle } from '../../drive/bicycle';
import { resetRoad } from '../../drive/road-state';
import type { Traffic } from '../../drive/traffic';
import type { Actor, Motion, Place, PlaceBuilder } from '../place';
import { WaterBody } from '../../motion/wade';
import { openBuild, openPlace } from '../../open/build';
import { Wardrobe, type Dressed, type Outfit } from '../../open/clothing';
import { outfit } from '../../open/clothing-outfits';
import type { Reef, ReefKind } from '../../open/reef';
import { Sand } from '../../open/sand';
import { Trail, type Marker } from '../../open/trail';
import type { Water } from '../../open/water';
import type { BeatId } from '../../play/beats';
import { sky } from '../town-sky';
import { unloadLamps } from '../town-sky-lamps';
import { baladLife } from './balad';
import { buildBeach } from './beach';
import { buildBoatyard, type Yard } from './boatyard';
import { corners, palms, signs } from './dressing';
import { buildGround } from './ground';
import { buildHarbour, type Harbour } from './harbour';
import { allHouses } from './houses';
import { Batch, palette } from './kit';
import { ahwa, bakery, fishMarket, harbourLight, home, hotel, mosque, school } from './landmarks';
import { buildLife } from './life';
import { buildExtras } from './people';
import { GLOW, keyOf, LAMPLIGHT, LOOKS, SLOTS, streetLamps } from './light';
import { AREA, PARKED, PLAN, REEF } from './plan';
import { buildSea } from './sea';
import { buildSouk } from './souk';
import { buildTraffic } from './traffic';
import { upperTown } from './uptown';

/**
 * Marsa Sadaf, a working town on Egypt's Red Sea (design section 1): Yara's day.
 * Every coordinate is in `plan.ts`; each part of the world has its own file.
 */

/** What the story builder may reach for: the water and reef, Yara's swimming, the boats, the yard. */
export interface RedSeaWorld {
  sea: Water;
  reef: Reef;
  /** Yara in the water (null until the place is assembled). `swims.swim.lookUnder(true)` once she has the mask. */
  swims: WaterBody | null;
  harbour: Harbour;
  yard: Yard;
  /** How strong the north wind is now, 0..1 (kites fly above 0.3). */
  wind(): number;
  /** Dress Yara: her stretch's clothes are put on in `begin`; a story may add the mask. */
  dress(outfit: Outfit): Promise<void>;
}

/** The world handles of a Marsa Sadaf place, or null for any other place. */
export const redseaWorld = (place: Place): RedSeaWorld | null => (place as Place & { redsea?: RedSeaWorld }).redsea ?? null;

/** What Yara wears in each stretch: her own headscarf and tunic, and the same cut in dark swim cloth in the afternoon (design 1.5). */
const OUTFITS: Record<'sea-morning' | 'sea-afternoon' | 'sea-night', Outfit> = {
  'sea-morning': outfit('yara'),
  'sea-afternoon': outfit('yara-swim'),
  'sea-night': outfit('yara'),
};
const WIND: Record<'sea-morning' | 'sea-afternoon' | 'sea-night', number> = { 'sea-morning': 0.2, 'sea-afternoon': 0.75, 'sea-night': 0.6 };

const NOTES: Record<ReefKind, string> = {
  anthias: 'Anthias: orange, in clouds over the coral heads',
  'sergeant-major': 'Sergeant major: striped, busy, never far',
  parrotfish: 'Parrotfish: you can hear it crunching the coral',
  clownfish: 'Clownfish: a pair in their anemone',
  anemone: 'Anemone: the clownfish never leave it',
  'giant-clam': 'Giant clam: shuts when a hand waves over it',
  'blue-spotted-ray': 'Blue-spotted ray: flat on the sand, then gone',
  hawksbill: 'Hawksbill turtle: along the drop-off, unhurried',
  'brain-coral': 'Brain coral: a slow round boulder',
  'table-coral': 'Table coral: a flat shelf on one leg',
  'staghorn-coral': 'Staghorn coral: pale-tipped branches',
  'sea-fan': 'Sea fan: a lace held up to the current',
};

export const buildRedSea: PlaceBuilder = async (c) => {
  const b = openBuild(c, PLAN);
  const { own, scene } = b;

  // ---- materials first, all at once
  const pal = await palette(b);
  const batch = new Batch(pal);
  const trail = new Trail(c.stage.renderer, own, { size: 64 });
  // The north wind blows from the north, toward +z.
  const sand = new Sand(trail, { x: 0.1, z: 1 }, { kit: c.kit });

  // ---- the sea and its reef, then what stands on the land
  const { water: sea, reef: life, update: openSea } = await buildSea(b);
  await buildGround(b, batch, sand);
  allHouses(batch, b);
  mosque(batch, b);
  fishMarket(batch, b);
  const cafe = ahwa(batch, b);
  harbourLight(batch, b);
  school(batch, b);
  hotel(batch, b);
  bakery(batch, b);
  home(batch, b);
  buildSouk(batch, b);
  const neighbours = baladLife(batch, b);
  const harbour = buildHarbour(batch, b, sea);
  const yard = buildBoatyard(batch, b);
  const shore = buildBeach(batch, b);
  streetLamps(batch, b);
  const uptown = upperTown(batch, b);
  const trees = palms(batch, b, uptown);
  const benches = corners(batch, b);
  signs(b);
  batch.finish(b);

  // ---- light: after every lamp is listed
  const above = sky(b, { looks: LOOKS, lamplight: LAMPLIGHT, glow: GLOW, slot: SLOTS, area: AREA, eye: [30, 24, -20], shadowReach: 64 });

  // ---- people, cars, her bicycle
  const people = await buildLife(b, { ahwaChairs: cafe.chairs, beachChairs: [...shore.chairs, ...benches] });
  const { crowd, seats } = people;
  const extras = await buildExtras(b, { wardrobe: people.wardrobe, looks: people.looks, seats, neighbours, shore });
  let cars: Traffic | null = null;
  cars = await buildTraffic(b, crowd);
  const bikeAt = PARKED.find((p) => p.id === 'bicycle')!;
  const bike = await bicycle(b, bikeAt, { ground: PLAN.ground, onRoad: PLAN.onRoad, surface: PLAN.surface, id: 'yara-bike', name: 'yara' });

  // ---- the stretch now, and Yara's swimming
  const state = { key: keyOf('sea-morning') as ReturnType<typeof keyOf>, motion: null as Motion | null, swims: null as WaterBody | null, dressed: null as Dressed | null, dressing: 0, me: null as Actor | null };
  const wardrobe = new Wardrobe(c.kit, own);
  const eye = new Vector3();
  const world: RedSeaWorld = {
    sea, reef: life, swims: null, harbour, yard,
    wind: () => WIND[state.key],
    dress: async (outfit) => {
      const ticket = ++state.dressing;
      if (!state.me) return;
      // The old clothes come off first: taking them off afterwards would also undo the new paint.
      state.dressed?.remove();
      state.dressed = null;
      const made = await wardrobe.dress(state.me.person, outfit);
      // A later outfit asked for meanwhile wins.
      if (ticket !== state.dressing) { made.remove(); return; }
      state.dressed = made;
    },
  };

  const place = await openPlace(b, {
    crowd, vehicles: [bike],
    motionFor: (who) => (who.name === PLAN.playerName ? state.motion : null),
    muffle: () => (sea.view.under ? 1 : 0),
    lists: () => [{ title: 'Seen on the reef', rows: life.seen().map((k) => NOTES[k]) }],
    seats: () => seats.all.filter((s) => seats.who(s.id)).map((s) => s.id),
    begin: (beat, stretch) => {
      state.key = keyOf(beat.id as BeatId);
      above.set(state.key);
      crowd.begin(beat.id, new Vector3(stretch.spawn.x, 0, stretch.spawn.z));
      extras.set(beat.id);
      cars?.begin(beat);
      // Clothes for the stretch (the player exists only once openPlace has made her).
      if (state.me) void world.dress(OUTFITS[state.key]);
    },
    update: (dt, now, camera, focus) => {
      const me = state.me!;
      state.motion = state.swims?.update(dt) ?? null;
      above.update(dt, now, camera, focus);
      crowd.update(dt, now, camera, focus);
      extras.update(dt, now, camera, focus);
      cars?.update(dt, now, camera);
      trail.watch([me.person as Marker, ...crowd.census().map((p) => p.person as Marker)], focus);
      trail.update(focus);
      trees.update(camera);
      sea.update(dt, now, camera);
      openSea(camera);
      life.update(dt, now, c.stage.camera, state.swims?.motion ? me.person.position : null, sea.view.under);
      harbour.update(now, camera);
      shore.update(dt, now, WIND[state.key]);
      // Past the channel buoys a slow current turns her back (design 1.5): there is no wall.
      // The swim keeps its own place and writes the body from it, so the current has to move that:
      // SwimMotion has no way in for a current yet (see the report's needs), hence the cast.
      const afloat = state.swims?.motion ? (state.swims.swim as unknown as { at?: { x: number } }).at : null;
      if (afloat && afloat.x > REEF.buoys + 1) afloat.x -= (afloat.x - REEF.buoys - 1) * Math.min(1, dt * 1.2);
      eye.copy(camera);
    },
    reset: () => {
      state.swims?.release();
      state.motion = null;
      crowd.reset(state.me?.person.position ?? null);
      extras.reset();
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
  state.swims = new WaterBody(me, sea);
  world.swims = state.swims;
  await world.dress(OUTFITS[state.key]);
  void scene;
  return Object.assign(place, { redsea: world });
};
