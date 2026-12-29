import type { Vector3 } from 'three';
import type { Disposables } from '../open/dispose';
import type { Actor, Hotspot, Place, PlaceContext, Stand } from '../places/place';
import type { BeatId } from './beats';
import type { Item } from './item';
import type { Timeline } from './timeline';
import type { RoadEvent, Vehicle } from './vehicle';

/** Something the player can say or do right now. Walking on is always possible too. */
export interface Reply { id: string; label: string }

/** The player's body, lent to a story for as long as the player does not want to move on. */
export interface Loan {
  /** True once the player pushes to walk away. Stop then, and leave the body standing. */
  left(): boolean;
  /** Walk to a spot. False when the player went elsewhere on the way. */
  walkTo(stand: Stand, at: Vector3): Promise<boolean>;
  /** Offer keys (E, F) and wait: resolves with the key, or '' when the player moved on or the time is up. */
  keys(actions: { key: 'E' | 'F'; label: string }[], seconds?: number): Promise<string>;
  /** Ease the camera to an authored view, or null for the usual one. */
  view(shot: { position: Vector3; target: Vector3; fov: number } | null, seconds?: number): void;
}

export interface Ending {
  /** Told back at the end of the evening: what the player did, never what it says about them. */
  title: string;
  text: string;
  /** The matching choice in content/seasons, kept so it can be scored later. Nothing is scored here. */
  season?: { vignette: string; choice: string };
}

/**
 * What a moment can do while it is going on. The player keeps full control the whole
 * time: they can walk away, drive off or do something else. Nothing here takes the camera.
 */
export interface MomentStage {
  /** This moment's own clock. It stops when the moment is left. */
  readonly time: Timeline;
  readonly player: Actor;
  /** The car the player is sitting in, if any. */
  readonly car: Vehicle | null;
  /** Metres from the player to a point on the ground. */
  distance(to: Vector3): number;
  /** Someone speaks: a line floats by their head while everything goes on. Resolves when it has been read. */
  say(who: Actor | Vector3, name: string, text: string): Promise<void>;
  /** The player's own passing thought, at the bottom of the picture. Resolves when it has been read. */
  think(text: string): Promise<void>;
  /**
   * Offer up to three things to say or do. Resolves with the one picked, or null once
   * `until` is true: the player said nothing, and that is an answer too.
   */
  offer(replies: Reply[], until: (waited: number) => boolean): Promise<string | null>;
  /**
   * Put something in the world that can be used with E while this lasts. Returns how to take it away. `fromCar`: also works from the driver's seat.
   * `bias` (metres, default 0.5): how much nearer than it is the prompt counts when several are in reach. Doors, seats and counters
   * count 0, the way on 0.7; something always at hand, like the phone's camera, should give a negative one so they win E.
   */
  prompt(spot: { id: string; prompt: string; at: Vector3 | (() => Vector3); reach?: number; fromCar?: boolean; bias?: number; run: () => void | Promise<void> }): () => void;
  /**
   * Borrow the player's body for something physical: sitting down, throwing a stone. Replies
   * can still be offered. Resolves with null when the player is busy or driving. Whatever
   * happens inside, leave them upright: clear `person.seat`, stop acts, let go of things.
   */
  borrow<T>(run: (loan: Loan) => Promise<T>): Promise<T | null>;
  /** Turn the player's eyes to something, or null to let them look where they like. */
  gaze(at: Vector3 | (() => Vector3) | null): void;
  /** Nobody else's story is talking or waiting for an answer near the player: a good time to begin. */
  readonly quiet: boolean;
  /** Show a quiet marker on something, or null for none. */
  mark(at: Vector3 | (() => Vector3) | null): void;
  /** Tell the game what the player now carries, after hands.receive or hands.pickUp, or null when it is gone. */
  carry(item: Item | null): void;
  sound(name: string, at?: Vector3): void;
  /**
   * Change the objective line at the top (and in the journal) to say what this moment now asks:
   * "Close the sluice before the ditch runs over." It stays after the moment has ended, until
   * another call, `objective(null)` (the chapter's own line again) or the next stretch.
   */
  objective(text: string | null): void;
}

/**
 * Something that happens in the world whether or not the player joins in. The game calls
 * `run` when the player first comes within `radius`; ignoring it is fine and is remembered
 * only as having passed by.
 */
export interface Moment {
  id: string;
  /** Name in the journal once noticed. */
  title: string;
  /** One line for the journal: what can be seen from here, not what to do. */
  notice: string;
  beats: BeatId[];
  /** Where it is, for the map and for noticing. */
  at: Vector3 | (() => Vector3);
  radius: number;
  /** Leaving this far behind ends it. Default 30 m; Infinity while something travels along. */
  leave?: number;
  /** Activities can be done again and again and are not told back at the end. */
  repeat?: boolean;
  endings: Record<string, Ending>;
  /** Resolves with the id of an ending, or null when it came to nothing. */
  run(s: MomentStage): Promise<string | null>;
  /** People in it, drawn and moved by the game while the beat is on. */
  actors: Actor[];
  /** Somebody plays here while the beat is on, whether or not the player stops; null for a pause. */
  music?(): Vector3 | null;
  /** Runs every frame while the beat is on, noticed or not. */
  update?(dt: number, now: number): void;
  /**
   * Put everything back, ready to be met. Also called when it ends early. `beat` is given when a
   * part of the day begins, and says which.
   */
  reset(beat?: string): void;
  /** The road tells what the driver did, for moments that care. */
  onRoad?(e: RoadEvent): void;
  /** Take away what is outside the scene (overlays on the page, listeners) when the place is unloaded. Called once. */
  dispose?(): void;
  /**
   * Tools only (tools/story-check.mjs), never called in play: make ready what a player would
   * have done before taking part, e.g. put the skates on for a practice on the ice. Called
   * once the player stands near the moment, before it is met. Give back a spot to have the
   * player stood there instead of where the check put her (on the ice, not on the mats beside it).
   */
  forCheck?(): void | { x: number; z: number; yaw?: number } | Promise<void | { x: number; z: number; yaw?: number }>;
  /**
   * Tools only (tools/story-check.mjs): ids of items that leave with somebody on purpose when
   * the moment ends (a box of dates sold to a visitor, a coffee the friend takes along). Not
   * flagged as not given back, whoever holds them.
   */
  carriedOff?: readonly string[];
}

export type MomentBuilder = (c: PlaceContext & {
  place: Place; time: Timeline;
  /** Keep a picture the player took (a small JPEG data URL) in the album of the journey being played. */
  keep(url: string): void;
  /** In an open place: its list of things to free with it (render targets, listeners, DOM nodes; see api.md 2.4). Not in Harbor. */
  own?: Disposables;
}) => Promise<Moment>;
export type { Hotspot };
