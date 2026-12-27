import { Vector3 } from 'three';
import type { LabStart } from '../open/lab';
import { reef, type Reef } from '../open/reef';
import type { Disposables } from '../open/dispose';
import type { Water } from '../open/water';
import type { Quality } from '../render/pixels';
import { cycles, hashView, reefBed, seascape } from './water';

/**
 * The reef on its own, over the water lab's cross-section of Marsa Sadaf:
 * `/?lab=reef[&off=1][&turtle=0]`. Move the view with `location.hash = 'eye=x,y,z&at=x,y,z'`
 * (or `follow=hawksbill` to keep beside one thing);
 * add `&swim=x,y,z` to put a swimmer there (fish give way) and `&wave=x,y,z` to wave a hand
 * (clams within 1.5 m close). `off=1` draws the same water without the reef, to time it by
 * difference.
 */

/** How thickly coral grows across the lab's section: dense on the crest, less down the wall, a few heads in the lagoon. */
export function reefCover(x: number, z: number): number {
  const wander = Math.sin(z * 0.045) * 3 + Math.sin(z * 0.13 + 1.1) * 1.2;
  const crestIn = 158 + wander * 0.5;
  const crestOut = 178 + wander;
  if (x >= crestIn - 1 && x <= crestOut) return 0.95;
  if (x > crestOut && x < crestOut + 14) return 0.6;
  if (x > 120 && x < crestIn - 1) return 0.02 + 0.06 * Math.max(0, Math.sin(x * 0.31) * Math.sin(z * 0.23));
  return 0;
}

/** The lab's reef: the crest of the water lab's Marsa Sadaf section, between z 85 and 165. */
const lagoon = (water: Water, own: Disposables, quality: () => Quality, turtle: boolean): Reef => reef({
  water, bed: reefBed, cover: reefCover, area: { x0: 140, x1: 196, z0: 85, z1: 165 },
  heads: 700, rock: 1600, clams: 14, clamsAt: [{ x: 163, z: 119.5 }], anemone: { x: 166, z: 121 }, ray: { x: 151, z: 117 },
  turtle: turtle ? [{ x: 184, y: -2.6, z: 104 }, { x: 186, y: -2.4, z: 140 }, { x: 191, y: -3.8, z: 152 }, { x: 193, y: -4.2, z: 112 }] : null,
  seed: 3, own, quality,
});

const start: LabStart = async (c) => {
  // `cycles=n`: build and free the sea and the reef n times first and report what the graphics card kept.
  const n = Number(c.params.get('cycles') ?? 0);
  const kept = n > 0 ? await cycles(c, 'sea', n, (sc, own) => { sc.scene.add(lagoon(sc.water!, own, () => c.stage.quality, true).group); }) : {};
  const s = await seascape(c, 'sea', c.own);
  const water = s.water!;
  const made: Reef | null = c.params.get('off') === '1' ? null : lagoon(water, c.own, () => c.stage.quality, c.params.get('turtle') !== '0');
  if (made) s.scene.add(made.group);
  c.stage.show(s.scene, { exposure: 1, bloom: 0.35, vignette: 0.25 }, 600);
  let key = '-';
  let hour: string | null = null;
  let swimmer: Vector3 | null = null;
  let t = 0;
  let closed = 0;
  return {
    update(dt, now) {
      const v = hashView({ eye: [160, -0.5, 118], at: [168, -1.8, 122] });
      if (v.key !== key) {
        key = v.key;
        c.stage.camera.position.copy(v.eye);
        c.stage.camera.lookAt(v.at);
        c.stage.camera.updateMatrixWorld();
        if (v.hour !== hour) { hour = v.hour; s.setHour(v.hour); }
        const h = new URLSearchParams(location.hash.slice(1));
        const read = (k: string): Vector3 | null => { const n = (h.get(k) ?? '').split(',').map(Number); return n.length === 3 && n.every(Number.isFinite) ? new Vector3(n[0], n[1], n[2]) : null; };
        swimmer = read('swim');
        const wave = read('wave');
        if (wave && made) closed = made.wave(wave);
      }
      // `follow=<kind>` keeps the camera a few metres off that thing (the turtle moves).
      const follow = new URLSearchParams(location.hash.slice(1)).get('follow');
      const target = follow ? made?.census.find((x) => x.kind === follow) : undefined;
      if (target) {
        c.stage.camera.position.set(target.at.x - 2.2, target.at.y + 0.6, target.at.z - 1.6);
        c.stage.camera.lookAt(target.at);
      }
      const t0 = performance.now();
      s.update(dt, now);
      made?.update(dt, now, c.stage.camera, swimmer, water.view.under);
      t = performance.now() - t0;
    },
    stats: () => ({ ...kept, updateMs: +t.toFixed(3), under: water.view.under ? 1 : 0, seen: made?.seen().length ?? 0, closed, heads: made?.census.length ?? 0 }),
  };
};

export default start;
