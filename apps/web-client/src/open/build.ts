import { Group, Scene, Vector3 } from 'three';
import type { Actor, CastName, CrowdApi, Hotspot, Motion, Place, PlaceContext, PlaceId, StepSurface } from '../places/place';
import type { TownBuild } from '../places/town-build';
import { journeyOf, type Beat, type BeatId } from '../play/beats';
import { Hearing } from '../play/hearing';
import type { Vehicle } from '../play/vehicle';
import type { Look } from '../render/stage';
import { tile } from '../render/tile';
import type { MapSheet } from '../ui/map-sheet';
import { actor } from '../world/build';
import { CollisionWorld } from '../world/collision';
import { seeded } from '../world/models';
import { Owned, type Disposables } from './dispose';
import type { Rect, Road, Stand } from './types';

/** Where one stretch of the day starts and leads. */
export interface Stretch {
  spawn: Stand;
  /** Camera direction at the start, radians. */
  view: { yaw: number; pitch: number };
  /** Slow establishing shot shown before control is handed over. */
  opening: Place['opening'];
  /** The way on. */
  exit: Pick<Hotspot, 'at' | 'stand' | 'prompt' | 'reach'>;
}

/**
 * Everything about an open place that is known before anything is built: its map as data
 * and functions. A place keeps this in its own `plan.ts`; the engine, the tools and the
 * place's own builders all read the same one.
 */
export interface OpenPlan {
  id: PlaceId;
  /** The ground bodies may be on. Walking stops at its edge. */
  area: Rect;
  /** Height a foot or a wheel rests at. */
  ground(x: number, z: number): number;
  /** On tarmac, kerb to kerb. */
  onRoad(x: number, z: number): boolean;
  /** What a footstep sounds like here. */
  surface(x: number, z: number): StepSurface;
  roads: readonly Road[];
  /** Where vehicles wait. `yaw` is the way the bonnet points. */
  parked: readonly (Stand & { id: string })[];
  /** Fixed views for the tools: where to stand, on free ground clear of parked vehicles; `id` names the picture. */
  tour: readonly (Stand & { id?: string; at?: boolean })[];
  map: MapSheet;
  playerName: CastName;
  /** Which shipped body plays them until they have their own; the name itself if left out. */
  playerBody?: CastName;
  /** One entry for every beat that happens here. */
  stretches: Partial<Record<BeatId, Stretch>>;
  look: Partial<Look>;
  /** How far the camera sees, metres. */
  far: number;
  /** Starts `rand()`: the same place is built every time. */
  seed: number;
  /** Side of the squares the fixed scenery is merged into, metres; 45 if left out. */
  tile?: number;
}

/**
 * Shared by everything that builds an open place, as `TownBuild` is in Harbor (and it is
 * one, so the sky, the lamps and whatever else takes a `TownBuild` take this). Each part
 * adds to it. There is no other state: nothing a new place makes lives in a module.
 */
export type OpenBuild = TownBuild & {
  plan: OpenPlan;
  /** Whatever the scene sweep cannot find goes in here: render targets, data textures, listeners, DOM nodes. */
  own: Disposables;
  /** Seeded, 0..1. Use it instead of Math.random for anything that decides where or what something is. */
  rand(): number;
  /**
   * What moves and is heard: tell it about donkeys (`hearing.donkey(d)`) and carts
   * (`hearing.cart(c)`); the player's swimming and skating are connected by the game itself.
   */
  hearing: Hearing;
};

/** Start building: an empty scene, the group of what never moves, the collision world and the lists parts add to. */
export function openBuild(c: PlaceContext, plan: OpenPlan): OpenBuild {
  const scene = new Scene();
  scene.name = plan.id;
  const fixed = new Group();
  fixed.name = 'fixed';
  scene.add(fixed);
  return {
    kit: c.kit, cast: c.cast, time: c.time, stage: c.stage, scene, fixed, world: new CollisionWorld({ ...plan.area }),
    lamps: [], glows: [], tints: [], ticks: [], plan, own: c.own ?? new Owned(), rand: seeded(plan.seed), hearing: new Hearing(),
  };
}

/** What a place adds to the common shape once its parts are built. */
export interface OpenParts {
  /** People walking about, or null for none. */
  crowd?: CrowdApi | null;
  hotspots?: Hotspot[];
  /** People of the place itself, besides the player. */
  actors?: Actor[];
  vehicles?: Vehicle[];
  onHorn?: Place['onHorn'];
  /** Swimming, skating: asked every frame while the player walks freely. */
  motionFor?: (who: Actor) => Motion | null;
  /** Extra lists for the journal ("Seen on the reef"). */
  lists?: () => { title: string; rows: string[] }[];
  /** How muffled the world sounds, 0..1 (`water.view.under ? 1 : 0`). */
  muffle?: () => number;
  /** Ids of seats held (`book.all.filter((s) => book.who(s.id)).map((s) => s.id)`), for the rebuild proof. */
  seats?: () => string[];
  /** A stretch begins: set the light, the people and the cars for it. Spawn, view, opening and exit are already set. */
  begin?(beat: Beat, stretch: Stretch): void;
  /** Every frame, before the build's own `ticks`. `focus` is the player. */
  update?(dt: number, now: number, camera: Vector3, focus: Vector3): void;
  /** Put the place's own people and things back at the start of the stretch. */
  reset?(): void;
  /** Runs first when the place is unloaded, before `own` is emptied: module-wide things to put back (`resetRoad()`, `unloadLamps()`). */
  dispose?(): void;
}

/**
 * Finish an open place: merge and batch what never moves, make the player, and assemble the
 * `Place` with its `open` descriptor. Call it last, when every part has added what it has
 * to `c.fixed`; whatever is added to the scene afterwards is drawn on its own.
 *
 * The place starts in the first stretch of its plan, so it is complete as soon as it is
 * returned. `begin` throws for a beat the plan has no stretch for.
 */
export async function openPlace(c: OpenBuild, parts: OpenParts = {}): Promise<Place> {
  const { plan, scene, world } = c;
  tile(c.fixed, plan.tile ?? 45);

  const player = actor(plan.playerName, await c.cast.person(plan.playerBody ?? plan.playerName, { full: true }), world, c.time);
  // Other people may wear the same body: the traffic lets this one by on foot (`TrafficPlan.player`).
  player.person.object.userData.player = true;
  player.person.ground = plan.ground;
  scene.add(player.person.object);

  const ids = Object.keys(plan.stretches) as BeatId[];
  if (!ids.length) throw new Error(`Open place "${plan.id}" has no stretches`);
  const stretchOf = (id: BeatId): Stretch => {
    const s = plan.stretches[id];
    if (!s) throw new Error(`Open place "${plan.id}" has no stretch for beat "${id}"`);
    return s;
  };
  const first = stretchOf(ids[0]);
  let disposed = false;

  const place: Place = {
    id: plan.id, scene, world, playerName: plan.playerName, far: plan.far, look: plan.look,
    spawn: { ...first.spawn }, view: { ...first.view }, opening: first.opening,
    surface: plan.surface,
    hotspots: parts.hotspots ?? [], drops: [],
    exit: { id: 'exit', line: '', enabled: true, ...first.exit },
    actors: [player, ...(parts.actors ?? [])],
    vehicles: parts.vehicles, onHorn: parts.onHorn, motionFor: parts.motionFor,
    open: {
      ground: plan.ground, onRoad: plan.onRoad, roads: plan.roads, parked: plan.parked, map: plan.map, tour: plan.tour,
      crowd: parts.crowd ?? null,
      tight: true,
      // Read by the game through `hearingOf(place)`; not part of the place contract.
      ...({ hearing: c.hearing } as object),
      ...(parts.lists ? { lists: parts.lists } : {}), ...(parts.muffle ? { muffle: parts.muffle } : {}), ...(parts.seats ? { seats: parts.seats } : {}),
      dispose: () => {
        if (disposed) return;
        disposed = true;
        // The place's own undoing first: it may still need what `own` holds.
        try { parts.dispose?.(); } finally { c.hearing.dispose(); c.own.dispose(); }
      },
    },
    begin: (beat) => {
      const s = stretchOf(beat.id);
      Object.assign(place.spawn, s.spawn);
      Object.assign(place.view, s.view);
      place.opening = s.opening;
      Object.assign(place.exit, s.exit);
      player.person.place(s.spawn.x, s.spawn.z, s.spawn.yaw);
      for (const g of c.glows) g.material.emissiveIntensity = g[beat.hour ?? 'golden'];
      parts.begin?.(beat, s);
    },
    update: (dt, now, camera) => {
      parts.update?.(dt, now, camera, player.person.position);
      for (const t of c.ticks) t(dt, now, camera);
      c.hearing.update();
    },
    reset: () => {
      player.hands.reset();
      player.walker.cancel();
      player.person.place(place.spawn.x, place.spawn.z, place.spawn.yaw);
      parts.reset?.();
      c.hearing.reset();
    },
  };
  place.begin!(journeyOf(ids[0]).beats.find((b) => b.id === ids[0])!);
  return place;
}
