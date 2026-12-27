import type { Matrix4, Scene, Vector3 } from 'three';
import type { Beat } from '../play/beats';
import type { Moment } from '../play/moment';
import type { Vehicle } from '../play/vehicle';
import type { FingerPoseName } from '../character/hands';
import type { Person } from '../character/person';
import type { Handling } from '../play/handling';
import type { Item } from '../play/item';
import type { Timeline } from '../play/timeline';
import type { Walker } from '../play/walker';
import type { Disposables } from '../open/dispose';
import type { Mover, Road, Stand } from '../open/types';
import type { Bounce, Look, Stage } from '../render/stage';
import type { MapSheet } from '../ui/map-sheet';
import type { CollisionWorld } from '../world/collision';
import type { Kit } from '../world/kit';

export type PlaceId = 'bedroom' | 'street' | 'cafe' | 'town' | 'bookshop' | 'launderette' | 'redsea' | 'siwa' | 'stockholm';
/** The places that are open towns; the review and the tools read this instead of testing for 'town'. */
export const OPEN_PLACES: readonly PlaceId[] = ['town', 'redsea', 'siwa', 'stockholm'];
export type StepSurface = 'wood' | 'wet' | 'tile' | 'stone' | 'grass' | 'gravel' | 'sand' | 'snow' | 'ice' | 'shallows' | 'salt';
export type CastName = 'noor' | 'amira' | 'visitor' | 'owner' | 'passerby' | (string & {});

/** Everybody who can appear, created on demand. */
export interface Cast {
  /** `full`: with its pictures at their shipped size even where the place is given smaller ones (the player's body). */
  person(name: CastName, o?: { full?: boolean }): Promise<Person>;
}

export type { Stand } from '../open/types';

/** Someone the scene controls. */
export interface Actor {
  name: string;
  person: Person;
  walker: Walker;
  hands: Handling;
  /** The place moves this actor itself, so the game must not run its path each frame. */
  manual?: boolean;
}

/** What a place may do while the player watches or takes part. */
export interface Stagecraft {
  readonly time: Timeline;
  readonly player: Actor;
  /** Give the camera an authored shot, or null to follow the player again. */
  shot(position: Vector3 | null, target?: Vector3, fov?: number, seconds?: number): void;
  sound(name: string, at?: Vector3): void;
  /** Let the player walk freely while the story waits for something. */
  play(objective: string, until: () => boolean): Promise<void>;
  caption(text: string, seconds?: number): Promise<void>;
  /** Step into another place and come back to the same spot later, without moving the story on. */
  visit(place: PlaceId): Promise<void>;
}

export interface Touch {
  side: 'L' | 'R';
  /** Palm target in world space, re-read every frame so it can move. */
  palm: () => Matrix4;
  /** Direction the hand comes from. */
  approach: Vector3;
  fingers: FingerPoseName;
  /** Runs while the hand rests there; `s` goes 0..1. */
  during?: (s: number) => void;
  seconds?: number;
  sound?: string;
}

/** Something worth walking up to. */
export interface Hotspot {
  id: string;
  prompt: string;
  /** Shown while looking. */
  line: string;
  at: Vector3;
  stand: Stand;
  /** How close the player must be, measured on the floor to `at`. */
  reach?: number;
  item?: Item;
  touch?: Touch;
  /** Optional close shot; otherwise the camera leans in over the shoulder. */
  shot?: { position: Vector3; target: Vector3; fov: number };
  /** Extra behaviour once the player has arrived. */
  act?: (s: Stagecraft) => Promise<void>;
  /** The way through to somewhere else: runs `act` and leaves everything after that to it. */
  passage?: boolean;
  enabled: boolean;
}

/** A spot where doing something answers the chapter's question. */
export interface Answer { at: Vector3; reach?: number }

/** Somewhere a carried item can be left. */
export interface Drop {
  id: string;
  prompt: string;
  accepts: string[];
  at: Vector3;
  stand: Stand;
  reach?: number;
  /** World transform for the item. */
  where: (item: Item) => Matrix4;
  line?: string;
  onPlaced?: (item: Item) => void;
}

export interface Place {
  id: PlaceId;
  scene: Scene;
  world: CollisionWorld;
  look: Partial<Look>;
  /** Left out for open places, which are lit by the sky alone. */
  bounce?: Bounce;
  /** How far the camera sees, metres. */
  far?: number;
  playerName: CastName;
  spawn: Stand;
  /** Camera direction at the start, radians. */
  view: { yaw: number; pitch: number };
  /** Slow establishing shot shown before control is handed over. */
  opening: { from: Vector3; to: Vector3; target: Vector3; fov: number };
  surface: (x: number, z: number) => StepSurface;
  hotspots: Hotspot[];
  drops: Drop[];
  /** The way on, offered after the choice. In a place visited on the side, the way back. */
  exit: Hotspot;
  actors: Actor[];
  /** Cars the player can use. */
  vehicles?: Vehicle[];
  /** The player sounded the horn or the bell here. */
  onHorn?: (at: Vector3) => void;
  /** Things that happen around here, taken part in or passed by. */
  moments?: Moment[];
  /** What each of the two choices looks like. */
  outcomes?: [(s: Stagecraft) => Promise<void>, (s: Stagecraft) => Promise<void>];
  /** The question was left open: whoever was waiting for an answer goes on with their evening. */
  unanswered?: (s: Stagecraft) => Promise<void>;
  /**
   * Where each answer is given. Without it both are said on the spot. With it the player
   * walks to the place that means the answer: going there is the choice.
   */
  answers?: [Answer, Answer];
  /** Get ready for a stretch of the story: light, people, where the player starts, the way on. */
  begin?: (beat: Beat) => void;
  /** Fires just before the choice is shown. */
  beforeChoice?: (s: Stagecraft) => Promise<void>;
  update: (dt: number, time: number, camera: Vector3) => void;
  /** Put every actor and prop back at the start. */
  reset: () => void;
  /** Called with true before light is baked and false after, e.g. to brighten a window. */
  baking?: (on: boolean) => void;
  /** Present on open places: what the engine asks instead of knowing which town this is. */
  open?: OpenPlace;
  /** Another way of getting about under the walking keys right now (swimming, skating), or null to walk. */
  motionFor?: (who: Actor) => Motion | null;
}

/** What an open place tells the engine about itself. */
export interface OpenPlace {
  /** Height a foot or a wheel rests at. */
  ground(x: number, z: number): number;
  /** On tarmac, kerb to kerb. */
  onRoad(x: number, z: number): boolean;
  /** For street names while riding, the map and the tools. */
  roads: readonly Road[];
  /** Where vehicles wait; the tools keep their views clear of them. */
  parked: readonly (Stand & { id: string })[];
  /** The journal's chart and the words for where a point is. */
  map: MapSheet;
  /** People walking about, or null for none. */
  crowd: CrowdApi | null;
  /**
   * Fixed views for tools/bot-tour and tools/place-check: where to stand, on free ground clear
   * of parked cars. With `at` the point is what to look at instead, and the tools find a stand
   * about six metres back from it (Harbor's views, kept as they always were). `id` names the picture.
   */
  tour: readonly (Stand & { id?: string; at?: boolean })[];
  /** Extra lists for the journal ("Seen on the reef"), read whenever it opens. */
  lists?(): { title: string; rows: string[] }[];
  /** How muffled the world sounds right now, 0..1: 1 with the camera well under water. Read every frame. */
  muffle?(): number;
  /** Put back to zero whatever counters play lets run on between restarts (frame phases, timers), so two runs from the same start can be compared exactly (Game.settle). */
  settle?(): void;
  /** Ids of the seats somebody holds, for the proof that a place built again is the same (Game.settle). */
  seats?(): string[];
  /**
   * The camera for tight places (`CameraRig.tight`): squeezed by walls or the ground it comes up
   * and over the shoulder, takes the free shoulder, and comes round behind her after an authored
   * view. `openPlace` sets it; a place without it (Harbor) keeps the rig it always had.
   */
  tight?: boolean;
  /** Frees everything this place made: GPU memory, sounds, listeners, DOM nodes, registries. Called once. */
  dispose(): void;
}

/** A way of moving that is not walking. The place hands one out while the body is in its medium. */
export interface Motion {
  readonly id: 'swim' | 'float' | 'skate';
  /** Same contract as Walker.steer: a world-space wish of length 0..1. */
  steer(dx: number, dz: number, hurry: boolean, dt: number): void;
  /** What the camera rig should be like meanwhile; left-out fields keep the rig's own. */
  readonly camera?: {
    distance?: number; height?: number; lag?: number; fov?: number; roll?: () => number;
    /** A heading the camera eases round to once the player has left it alone a moment (to circle a floating body); null leaves it where the player put it. */
    yaw?: () => number | null;
    /** How fast it goes round to `yaw`, radians a second; 1.2 when left out. */
    yawRate?: number;
  };
  /** Hand the body back upright, on ground, with `person.seat` null or fading out. */
  release(): void;
}

/** The people of an open place, as stories and traffic see them. */
export interface CrowdApi {
  /** People within `r` metres of (x, z), with their velocities. Fills and returns `out`. */
  peopleNear(x: number, z: number, r: number, out?: Mover[]): Mover[];
  /** Keep walkers off a round patch of ground a story has something on; null lets it go again. */
  keepClear(id: string, at: { x: number; z: number; r: number } | null): void;
  /** Bodies a story is using; the crowd stops borrowing them. */
  reserve(...bodies: string[]): void;
  /** Story people the crowd gives the same room as the player. */
  avoid(actors: () => readonly Mover[]): void;
  /** Traffic tells the crowd where its cars are, so people wait at kerbs. */
  carsForPeople(source: () => readonly Mover[]): void;
  /** Who is out right now and what they are doing. */
  census(): { body: string; state: string; person: Person }[];
}

export interface PlaceContext {
  kit: Kit;
  cast: Cast;
  time: Timeline;
  stage: Stage;
  /** Given to open places: everything the build makes that must be freed. */
  own?: Disposables;
}
export type PlaceBuilder = (c: PlaceContext) => Promise<Place>;
