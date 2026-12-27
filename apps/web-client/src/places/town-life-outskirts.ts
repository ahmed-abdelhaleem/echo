import { BoxGeometry, Color, CylinderGeometry, Float32BufferAttribute, Matrix4, Mesh, MeshStandardMaterial, Vector3, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Hour } from '../play/beats';
import { actor } from '../world/build';
import type { Actor } from './place';
import type { TownBuild } from './town-build';
import { groundAt, PIER } from './town-plan';

/*
 * A few people out of town, where the crowd never goes: somebody walking the clifftop path
 * on the headland and turning at each end to look at the sea, and somebody fishing from the
 * pier on a cool box with the rod propped on the rail. Each is drawn and moved only near the
 * camera, so they cost nothing from across the town.
 */

/** The clifftop path from the lighthouse down the headland, seaward of the coast road. */
export const HEADLAND: readonly { x: number; z: number }[] = [{ x: 185, z: 58 }, { x: 192, z: 52 }, { x: 197, z: 42 }, { x: 200, z: 28 }, { x: 201, z: 12 }, { x: 201, z: 4 }];
/** On the pier's west side, facing out over the rail. */
export const FISHING = { x: PIER.x0 + 0.75, z: 79, yaw: -Math.PI / 2 };
/** Out of the evening at these hours: nobody walks the cliffs after midnight. */
const WALKS: Record<Hour, boolean> = { golden: true, night: true, late: false };
/** Drawn within this, moved within 75 m as the game does its own people. */
const SEEN = 90;

/** One mesh: a cool box to sit on, a rod leaning out over the rail and its line down to the water. */
function tackle(): Mesh {
  const parts: [BufferGeometry, number, Matrix4][] = [];
  const at = (x: number, y: number, z: number, rz = 0): Matrix4 => new Matrix4().makeRotationZ(rz).setPosition(x, y, z);
  parts.push([new BoxGeometry(0.5, 0.4, 0.34), 0x2a6a8a, at(0, 0.2, 0)], [new BoxGeometry(0.52, 0.05, 0.36), 0xe8e4dc, at(0, 0.42, 0)]);
  // Butt by the box, resting on the rail, tip well out over the water (-X), its line straight down.
  const rod = new CylinderGeometry(0.008, 0.018, 3.2, 6);
  parts.push([rod, 0x2a2a2a, at(-1.1, 1.25, 0.25, Math.PI / 2 - 0.42)]);
  parts.push([new CylinderGeometry(0.002, 0.002, 2.6, 3), 0xd8d8d8, at(-2.55, 0.61, 0.25)]);
  const c = new Color();
  const gs = parts.map(([g, hex, m]) => {
    const n = g.index ? g.toNonIndexed() : g;
    n.deleteAttribute('uv');
    n.applyMatrix4(m);
    c.set(hex);
    const a = new Float32Array(n.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
    n.setAttribute('color', new Float32BufferAttribute(a, 3));
    return n;
  });
  const mesh = new Mesh(mergeGeometries(gs), new MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }));
  mesh.castShadow = true;
  return mesh;
}

export interface Outskirts { setHour(h: Hour): void; update(dt: number, camera: Vector3): void; reset(): void; readonly people: readonly Actor[] }

export async function outskirts(c: TownBuild): Promise<Outskirts> {
  const walker = actor('headland walker', await c.cast.person('town_b'), c.world, c.time);
  const angler = actor('angler', await c.cast.person('town_a'), c.world, c.time);
  for (const a of [walker, angler]) {
    a.person.ground = groundAt;
    a.person.setTint('body', new Color(a === walker ? 0x7a8f6a : 0x5a6a8a));
    c.scene.add(a.person.object);
  }
  const box = tackle();
  const deck = groundAt(FISHING.x, FISHING.z);
  box.position.set(FISHING.x + 0.05, deck, FISHING.z);
  c.scene.add(box);
  c.world.box('cool box', FISHING.x + 0.05, FISHING.z, 0.5, 0.34, { y1: deck + 0.45 });
  // Sitting on the box, a bench's depth back from its front edge, feet on the deck.
  const fx = Math.sin(FISHING.yaw);
  const fz = Math.cos(FISHING.yaw);
  const foot = (side: number): Vector3 => new Vector3(FISHING.x + fx * 0.27 + fz * side * 0.12, deck + 0.085, FISHING.z + fz * 0.27 - fx * side * 0.12);
  const seat = { hip: new Vector3(FISHING.x - fx * 0.17, deck + 0.45 + 0.1, FISHING.z - fz * 0.17), yaw: FISHING.yaw, clip: 'm_sit_chair_idle_relaxed_01', fade: 0.01, feet: { L: foot(1), R: foot(-1) } };
  const water = new Vector3(FISHING.x - 2.6, 0, FISHING.z + 0.25);

  let hour: Hour = 'golden';
  let leg = 0;
  let dir = 1;
  let pause = 0;
  const put = (): void => {
    walker.walker.cancel();
    const s = HEADLAND[0];
    walker.person.place(s.x, s.z, 0);
    leg = 0;
    dir = 1;
    pause = 0;
    angler.walker.cancel();
    angler.person.place(FISHING.x, FISHING.z, FISHING.yaw);
    angler.person.seat = seat;
    angler.person.lookTarget = water;
  };
  put();

  const near = (a: Actor, camera: Vector3, r: number): boolean => a.person.position.distanceToSquared(camera) < r * r;

  return {
    people: [walker, angler],
    setHour(h) { hour = h; put(); },
    reset: put,
    update(dt, camera) {
      // The walker goes on along the path whether seen or not; only the steps are skipped far off.
      const on = WALKS[hour];
      walker.person.object.visible = on && near(walker, camera, SEEN);
      if (on) {
        if (pause > 0) pause -= dt;
        else if (!walker.walker.busy) {
          const turn = leg + dir < 0 || leg + dir >= HEADLAND.length;
          if (turn) {
            // At either end, a while looking out to sea before turning back.
            dir = -dir;
            pause = 6;
            walker.person.play('f_idle_look_around_01', { fade: 0.5 });
          } else {
            leg += dir;
            walker.person.stopActs(0.4);
            const p = HEADLAND[leg];
            void walker.walker.goTo(p.x, p.z, null, 0.95);
          }
        }
        if (near(walker, camera, 75)) {
          walker.walker.follow(dt);
          walker.hands.beforeBody(dt);
          walker.person.update(dt);
          walker.hands.afterBody(dt);
        } else if (walker.walker.busy) {
          // Far off nobody sees the steps: slide along at walking pace.
          walker.walker.follow(dt);
        }
      }
      const seen = near(angler, camera, SEEN);
      angler.person.object.visible = seen;
      box.visible = seen || box.position.distanceToSquared(camera) < 160 * 160;
      if (seen && near(angler, camera, 75)) {
        angler.hands.beforeBody(dt);
        angler.person.update(dt);
        angler.hands.afterBody(dt);
      }
    },
  };
}
