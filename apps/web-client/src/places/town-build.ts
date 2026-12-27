import type { Color, Group, MeshStandardMaterial, Scene, Vector3 } from 'three';
import type { Hour } from '../play/beats';
import type { Timeline } from '../play/timeline';
import type { Stage } from '../render/stage';
import type { CollisionWorld } from '../world/collision';
import type { Kit } from '../world/kit';
import type { Cast } from './place';

/** A light that comes on after dark. Only the few nearest the player really shine; the rest just glow. */
export interface Lamp {
  at: Vector3; color: number; power: number; reach: number;
  /** False for light that has its own bulbs drawn (market strings): no halo of its own. */
  glow?: boolean;
}

/** A surface that gives off light, with its strength at each hour. */
export interface Glow { material: MeshStandardMaterial; golden: number; night: number; late: number }

/** Shared by everything that builds the town. Each part adds to it; the sky reads it. */
export interface TownBuild {
  kit: Kit;
  cast: Cast;
  time: Timeline;
  stage: Stage;
  scene: Scene;
  /**
   * Things that never move. After everything is built each direct child is put into the 45 m
   * square its middle lies in, and squares are merged by material. So add many small
   * children rather than one that spans the town, and share materials.
   */
  fixed: Group;
  world: CollisionWorld;
  lamps: Lamp[];
  glows: Glow[];
  /** Colours that follow the hour, e.g. the sea and the fog. */
  tints: { apply: (hour: Hour, sky: { horizon: Color; zenith: Color; sun: Color }) => void }[];
  /** Called every frame. */
  ticks: ((dt: number, now: number, camera: Vector3) => void)[];
}

/** The sky, the sun and every lamp. `K` names the place's lights: Harbor's hours, or a new place's beat ids. */
export interface Sky<K extends string = Hour> {
  set(key: K): void;
  update(dt: number, now: number, camera: Vector3, focus: Vector3): void;
  /** Frees the shadow map, the lamp halos, the dome and the reflection picture. The scene is not drawn again afterwards. */
  dispose(): void;
}

/** People and cars going about their evening. */
export interface Life {
  setHour(hour: Hour): void;
  update(dt: number, now: number, camera: Vector3): void;
  reset(): void;
  /** Counters that play lets run on (which frame far bodies think on, when the crowd is next thinned) back to zero, for `Game.settle`. */
  settle(): void;
}
