import type { Hour } from '../play/beats';
import type { CollisionWorld } from '../world/collision';

export { restOnGround } from '../open/rest';

type Spot = { x: number; z: number } | { position: { x: number; z: number } };
/** Everyone walking about near a point. */
export type Finder = (x: number, z: number, radius: number) => Iterable<Spot>;

interface Road {
  hour: Hour;
  /** Headlights and bicycle lamps on. Set by traffic when a stretch begins; a place without traffic sets it itself. */
  lights: boolean;
  /** Game time, seconds: set every frame by whoever runs the road (traffic's update). A horn is stamped with it. */
  now: number;
  /** The player's car while it exists: where it is and how fast it goes. */
  player: { x: number; z: number; yaw: number; speed: number; length: number; width: number; parked: boolean } | null;
  /** Cars driving round, for stories that want one to pass, and for checks. */
  traffic: readonly { x: number; z: number; yaw: number; speed: number }[];
  /** The bicycle while somebody rides it, so cars give it room. */
  bike: { x: number; z: number; yaw: number; speed: number } | null;
  /** Where and when a horn or a bell last sounded; cars and people near it notice. */
  honk: { x: number; z: number; at: number };
  /** The place's crowd, set by whoever owns it and cleared when it goes; null where nobody walks about. */
  finder: Finder | null;
}

/**
 * What the player's car, the traffic and the crowd need to know of each other, shared without
 * a cycle. One open place exists at a time, so there is one owner; `resetRoad()` hands it back clean.
 */
export const road: Road = { hour: 'golden', lights: false, now: 0, player: null, traffic: [], bike: null, honk: { x: 0, z: 0, at: -Infinity }, finder: null };

/** Back to how it was before any place used it. Called when an open place is unloaded. */
export function resetRoad(): void {
  road.hour = 'golden';
  road.lights = false;
  road.now = 0;
  road.player = null;
  road.traffic = [];
  road.bike = null;
  road.honk.x = road.honk.z = 0;
  road.honk.at = -Infinity;
  road.finder = null;
  pool.length = 0;
}

/**
 * A horn or a bell at (x, z): cars close by notice it (one waiting patiently goes; one
 * pulling out waits), and people can read `road.honk` to look round.
 */
export function honk(x: number, z: number): void {
  road.honk.x = x;
  road.honk.z = z;
  road.honk.at = road.now;
}

const pool: { x: number; z: number }[] = [];

/**
 * Everyone on foot near a point: the crowd (through `road.finder`) and anyone a story
 * walks about, who stands in the collision world as a small moving post.
 */
export function peopleAround(world: CollisionWorld, x: number, z: number, radius: number, out: { x: number; z: number }[]): { x: number; z: number }[] {
  out.length = 0;
  let k = 0;
  const put = (px: number, pz: number): void => {
    // Reuse the points from last time; nothing new is made each frame.
    const q = pool[k] ?? (pool[k] = { x: 0, z: 0 });
    k++;
    q.x = px;
    q.z = pz;
    out.push(q);
  };
  const find = road.finder;
  if (find) for (const p of find(x, z, radius)) {
    const at = 'position' in p ? p.position : p;
    put(at.x, at.z);
  }
  for (const b of world.blockers) {
    if (!b.moving || !b.enabled || b.hd !== 0 || b.hw > 0.5) continue;
    if (Math.abs(b.x - x) < radius && Math.abs(b.z - z) < radius) put(b.x, b.z);
  }
  return out;
}
