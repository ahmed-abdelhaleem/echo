import { Vector3, type Camera } from 'three';
import type { OpenBuild } from '../../open/build';
import { Fire } from '../../open/fire';
import { setLamp } from '../town-sky-lamps';

/**
 * Living flames in the fire barrels (api 3.8a): the square's three and the rink's two. Each is
 * an `open/fire` Fire standing at the barrel's rim, and its lamp (listed by `market.ts` and
 * `rink.ts` at the same spot) flickers with it, so the glow on the snow and on the faces round
 * it breathes with the flames.
 *
 * A Fire is three draws and is never culled by the renderer, so these are hidden here unless
 * the barrel is within `NEAR` metres and in the picture: from the bridge or the cliff they cost
 * nothing, and far off the barrel's own glowing embers and lamp still read.
 */

/** Rim of a barrel over the ground, metres (the iron is 0.9 tall). */
export const BARREL_RIM = 0.9;
/** Flames are drawn only this close, metres. */
const NEAR = 30;
/** Sparks only this close, metres. */
const SPARKS = 12;
/** The barrels' lamps, as `market.ts` and `rink.ts` list them. */
export const BARREL_LAMP = { color: 0xff8a3a, power: 6.5, reach: 8, over: 1.1 } as const;

interface Barrel { fire: Fire; at: Vector3 }

export class Barrels {
  private readonly list: Barrel[] = [];

  constructor(b: OpenBuild, spots: readonly { x: number; z: number }[]) {
    const ground = b.plan.ground;
    spots.forEach((p, i) => {
      const fire = new Fire(b.own, { height: 0.5, width: 0.42, sparks: 12, wind: { x: 0.25, z: 0.1 }, seed: 3 + i * 7 });
      const at = new Vector3(p.x, ground(p.x, p.z) + BARREL_RIM - 0.04, p.z);
      fire.object.position.copy(at);
      fire.object.name = `sth fire ${i}`;
      b.scene.add(fire.object);
      this.list.push({ fire, at });
    });
  }

  /** Every frame: flames and their lamps; `sees` says whether a point is in the picture. */
  update(now: number, camera: Camera, sees: (p: Vector3) => boolean, night: boolean): void {
    const eye = camera.position;
    for (const { fire, at } of this.list) {
      const level = fire.update(now, 1);
      if (night) setLamp(at, level);
      const d2 = eye.distanceToSquared(at);
      if (d2 > NEAR * NEAR || !sees(at)) fire.object.visible = false;
      // Sparks are a draw of their own and too fine to see beyond a few metres.
      const sparks = fire.object.getObjectByName('sparks');
      if (sparks) sparks.visible = d2 < SPARKS * SPARKS;
    }
  }
}
