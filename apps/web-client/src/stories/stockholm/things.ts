import { Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import type { Moment, MomentBuilder, MomentStage } from '../../play/moment';
import { seatPose } from '../../open/seat-pose';
import { cameraActivity } from '../shared/camera';
import { Gaze, quiet, type Props } from '../shared/kit';
import { ball, box, cyl, ease, Errand, flat, frames, groundOf, Homes, keysOf, palmOn, propsOf, worldOf, yawTo, dressedSomeone, winter, lend, hideUnseen, holdNow, prop, recall, solidGroup, standStill } from './kit';
import { grip, type ItemSpec } from '../../play/item';
import { DESIGN, POSTS, RINK, SNOW_TOPS, VIEWS } from './spots';
import { storyState } from './state';
import { DO } from './words';

/*
 * Gamla stan's things to do (design 3.4 and the getting-on of 3.5): warm your hands at a fire
 * barrel, throw a snowball off a wall's snow cap, ride the pulka down the park, lace skates at
 * the hire window, take a picture. Each can be done again, none is told back, and each leaves
 * the body upright with empty hands however it is left.
 */

const v1 = new Vector3();
const v2 = new Vector3();
const v3 = new Vector3();
const m1 = new Matrix4();
const nearestOf = <T extends { x: number; z: number }>(list: readonly T[], at: { x: number; z: number }): T => {
  let best = list[0];
  for (const p of list) if (flat(p, at) < flat(best, at)) best = p;
  return best;
};

// ---------------------------------------------------------------- warm your hands

/** Every fire barrel in the place: the two at the rink, three on Stortorget (where market.ts stands them). Rims 0.9 m up. */
const FIRES = [DESIGN.rinkBarrel, DESIGN.hat, DESIGN.squareBarrel, { x: 1, z: -31 }, { x: 12.5, z: 3 }] as const;
const RIM = 0.9;

export const fire: MomentBuilder = async (c) => {
  const W = DO.fire;
  const ground = groundOf(c);
  const me = c.place.actors[0];
  const START = { x: FIRES[0].x - 6, z: FIRES[0].z + 4, yaw: 0 };
  const stranger = await dressedSomeone(c, winter('passerby', ['coat', 'scarf', 'beanie'], { coat: 0x4a3b33, scarf: 0x7a8a99, beanie: 0x2b2b2e }), START);
  stranger.person.ground = ground;
  const errand = new Errand(stranger);
  const homes = new Homes(c.stage.camera);
  homes.add(stranger, START, () => stranger.home());
  const gaze = new Gaze();
  let near: { x: number; z: number } = FIRES[0];
  let warm = 0;
  let warming = false;
  let theirs = 0;
  let theirsOn = false;
  let at: { x: number; z: number } = FIRES[0];

  /** Both palms flat over the rim, a hand's breadth above it, toward the barrel's middle. */
  const palms = (who: typeof me, w: number, barrel: { x: number; z: number }): void => {
    const p = who.person;
    const yaw = yawTo(p.position, barrel);
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const y = ground(barrel.x, barrel.z) + RIM + 0.2;
    for (const [side, s] of [['L', 1], ['R', -1]] as const) {
      v1.set(barrel.x - fx * 0.2 + fz * s * 0.13, y, barrel.z - fz * 0.2 - fx * s * 0.13);
      palmOn(p, side, v1, v2.set(fx, 0, fz), v3.set(0, -1, 0), 'open', w);
    }
  };

  return {
    id: 'do-fire', title: W.title, notice: W.notice, beats: ['sth-day', 'sth-blue', 'sth-night'],
    at: () => v1.set(near.x, ground(near.x, near.z), near.z).clone(), radius: 2.6, repeat: true, actors: [stranger], endings: {},
    leave: 8,
    run: async (s) => {
      at = near;
      let go = false;
      const off = s.prompt({ id: 'warm', prompt: W.warm, at: new Vector3(at.x, ground(at.x, at.z) + RIM + 0.2, at.z), reach: 2, run: () => { go = true; } });
      try {
        await s.time.until(() => go, 1e9);
        off();
        await lend(c, s, async (loan) => {
          const yaw = yawTo(me.person.position, at);
          const stand = { x: at.x - Math.sin(yaw) * 0.62, z: at.z - Math.cos(yaw) * 0.62, yaw };
          if (!(await loan.walkTo(stand, new Vector3(at.x, ground(at.x, at.z) + RIM, at.z))) || loan.left()) return;
          warming = true;
          // A stranger steps up on the other side a while later, says it, and moves on.
          let t = 0;
          let spoke = false;
          await frames(s, (dt) => {
            t += dt;
            if (!spoke && t > 1.5 && !errand.going) {
              spoke = true;
              const other = { x: at.x + Math.sin(yaw) * 0.66, z: at.z + Math.cos(yaw) * 0.66 };
              // From well off across the square, not out of thin air a few steps away.
              stranger.home();
              let from = { x: other.x + Math.sin(yaw) * 12, z: other.z + Math.cos(yaw) * 12 + 2 };
              if (!stranger.walker.world.isFree(from.x, from.z, 0.3)) from = { x: other.x + Math.sin(yaw) * 6, z: other.z + Math.cos(yaw) * 6 + 1 };
              stranger.person.place(from.x, from.z, yaw + Math.PI);
              stranger.person.object.visible = true;
              void stranger.walker.goTo(other.x, other.z, yaw + Math.PI, 1.3).then(async () => {
                theirsOn = true;
                gaze.set(stranger, me);
                await s.say(stranger, W.stranger, W.cold);
                gaze.set(stranger, null);
                await s.time.wait(2.5);
                theirsOn = false;
                await s.time.wait(0.6);
                errand.go([{ x: other.x + Math.sin(yaw) * 9 + 4, z: other.z + Math.cos(yaw) * 9 }], 1.2);
              }).catch(() => {});
            }
            return loan.left();
          });
        });
        return null;
      } finally {
        off();
        warming = false;
        theirsOn = false;
        gaze.clear();
      }
    },
    update: (dt) => {
      if (!warming) near = nearestOf(FIRES, me.person.position);
      homes.update();
      errand.update();
      gaze.update();
      warm = ease(warm, warming, dt, 2.5);
      if (warm > 0 || warming) palms(me, warm, at);
      theirs = ease(theirs, theirsOn, dt, 2.5);
      if (theirs > 0 || theirsOn) palms(stranger, theirs, at);
      if (errand.going && flat(stranger.person.position, at) > 8) { errand.stop(); homes.later(stranger); }
      hideUnseen(c.stage.camera, [stranger]);
    },
    reset: () => {
      warming = false;
      theirsOn = false;
      warm = 0;
      theirs = 0;
      palms(me, 0, at);
      palms(stranger, 0, at);
      errand.stop();
      gaze.clear();
      homes.later(stranger);
    },
  };
};

// ---------------------------------------------------------------- snowballs

/** A thrown ball's flight; the lamp-posts ring when it hits one. */
interface Flight { ball: Mesh; v: Vector3; on: boolean }

export const snowball: MomentBuilder = async (c) => {
  const W = DO.snowball;
  const ground = groundOf(c);
  const p = propsOf(c);
  const me = c.place.actors[0];
  const keys = keysOf(c);
  const made = p.solid([p.part(ball(0.055, 8, 6), 0xf4f7fa, 0, 0)]);
  made.visible = false;
  c.place.scene.add(made);
  const flight: Flight = { ball: made, v: new Vector3(), on: false };
  let near = SNOW_TOPS[0];
  let top = SNOW_TOPS[0];
  /** Where the right palm is held, and how much. */
  const hand = new Vector3();
  let w = 0;
  let on = false;
  let fingers: 'plate' | 'wrap' = 'plate';
  let stage: MomentStage | null = null;
  const at = (): Vector3 => new Vector3(near.x, ground(near.x, near.z) + near.top, near.z);
  /** A point in front of her body: right, up from her feet, forward. */
  const body = (r: number, up: number, fw: number, out: Vector3): Vector3 => {
    const q = me.person;
    const fx = Math.sin(q.yaw);
    const fz = Math.cos(q.yaw);
    return out.set(q.position.x - fz * r + fx * fw, q.position.y + up, q.position.z + fx * r + fz * fw);
  };
  const glide = async (s: MomentStage, to: Vector3, seconds: number): Promise<void> => {
    const from = hand.clone();
    await s.time.run(seconds, (k) => { hand.lerpVectors(from, to, k * k * (3 - 2 * k)); });
  };

  return {
    id: 'do-snowball', title: W.title, notice: W.notice, beats: ['sth-day', 'sth-blue', 'sth-night'],
    at: () => at().setY(ground(near.x, near.z)), radius: 2.4, repeat: true, actors: [], endings: {},
    leave: 10,
    run: async (s) => {
      top = near;
      stage = s;
      let go = false;
      const off = s.prompt({ id: 'scoop', prompt: W.scoop, at: () => at(), reach: 1.9, run: () => { go = true; } });
      try {
        await s.time.until(() => go, 1e9);
        off();
        await lend(c, s, async (loan) => {
          const snow = new Vector3(top.x, ground(top.x, top.z) + top.top, top.z);
          const stand = { x: top.x - Math.sin(top.yaw) * 0.55, z: top.z - Math.cos(top.yaw) * 0.55, yaw: top.yaw };
          if (!(await loan.walkTo(stand, snow)) || loan.left()) return;
          keys.flush();
          // Scoop off the cap's top (no bending: it is at hand height), pack it at the chest.
          me.person.object.updateMatrixWorld(true);
          hand.setFromMatrixPosition(me.person.right.palmWorld(m1));
          on = true;
          fingers = 'plate';
          await glide(s, snow.clone().setY(snow.y + 0.03), 0.5);
          made.visible = true;
          fingers = 'wrap';
          await glide(s, body(0.1, 1.2, 0.28, v1).clone(), 0.45);
          quiet(s.think(W.help));
          // Hold E to draw back (A and D turn her), let go to throw; F lets it fall.
          let drawn = 0;
          let waited = 0;
          await frames(s, (dt) => {
            waited += dt;
            const turn = (keys.held('KeyA') || keys.held('ArrowLeft') ? 1 : 0) - (keys.held('KeyD') || keys.held('ArrowRight') ? 1 : 0);
            me.person.yaw += turn * 1.4 * dt;
            if (keys.held('KeyE')) drawn = Math.min(1, drawn + dt * 1.4);
            hand.lerp(body(0.1 + drawn * 0.2, 1.2 + drawn * 0.32, 0.28 - drawn * 0.46, v1), 0.25);
            return (drawn > 0 && !keys.held('KeyE')) || keys.pressed('KeyF') || loan.left() || waited > 30;
          });
          if (drawn > 0 && !loan.left()) {
            // Let go: the hand comes through, the ball flies along her heading.
            await glide(s, body(0.12, 1.25, 0.55, v1).clone(), 0.12);
            const speed = 7 + drawn * 7;
            // Aimed, as a thrower does, from the hand at a point ten metres ahead of her middle.
            const yaw = me.person.yaw;
            const q = me.person.position;
            const aim = Math.atan2(q.x + Math.sin(yaw) * 10 - made.position.x, q.z + Math.cos(yaw) * 10 - made.position.z);
            flight.v.set(Math.sin(aim) * speed * 0.95, speed * 0.3, Math.cos(aim) * speed * 0.95);
            flight.on = true;
          } else {
            made.visible = false;
          }
          // Her eyes go with it, out over the water, till it is down.
          if (flight.on) s.gaze(() => made.position);
          await s.time.wait(0.3);
        });
        await s.time.until(() => !flight.on, 4);
        return null;
      } finally {
        s.gaze(null);
        off();
        on = false;
        stage = null;
      }
    },
    update: (dt) => {
      if (!on) near = nearestOf(SNOW_TOPS, me.person.position);
      w = ease(w, on, dt, 4);
      if (w > 0 || on) {
        const fx = Math.sin(me.person.yaw);
        const fz = Math.cos(me.person.yaw);
        palmOn(me.person, 'R', hand, v2.set(fx, fingers === 'plate' ? -0.2 : 0.4, fz), v3.set(0, -1, 0), fingers, w);
        if (made.visible && !flight.on) { me.person.object.updateMatrixWorld(true); made.position.setFromMatrixPosition(me.person.right.palmWorld(m1)); }
      }
      if (flight.on) {
        const b = flight.ball;
        const x0 = b.position.x;
        const z0 = b.position.z;
        b.position.addScaledVector(flight.v, dt);
        flight.v.y -= 9.8 * dt;
        // A lamp-post: a ring. Swept along this frame's path, so a fast ball cannot pass through.
        for (const post of POSTS) {
          const h = b.position.y - ground(post.x, post.z);
          const dx = b.position.x - x0;
          const dz = b.position.z - z0;
          const k = Math.min(1, Math.max(0, ((post.x - x0) * dx + (post.z - z0) * dz) / Math.max(dx * dx + dz * dz, 1e-9)));
          if (h > 0 && h < 4.5 && Math.hypot(x0 + dx * k - post.x, z0 + dz * k - post.z) < 0.2) {
            stage?.sound('bell', b.position.clone());
            flight.on = false;
          }
        }
        if (b.position.y < ground(b.position.x, b.position.z) + 0.03) flight.on = false;
        if (!flight.on) b.visible = false;
      }
    },
    reset: () => {
      on = false;
      w = 0;
      palmOn(me.person, 'R', hand, v2, v3, 'relaxed', 0);
      flight.on = false;
      made.visible = false;
    },
  };
};

// ---------------------------------------------------------------- the pulka

/** A red plastic pulka, its seat 0.12 m up, along +Z (its cord is a mesh of its own: see `cordOf`). */
function pulka(p: Props): Mesh {
  return p.solid([
    p.part(box(0.5, 0.06, 1.0), 0xc8282a, 0, 0.05), p.part(box(0.05, 0.14, 1.0), 0xb02022, -0.24, 0.1), p.part(box(0.05, 0.14, 1.0), 0xb02022, 0.24, 0.1),
    p.part(box(0.5, 0.18, 0.06), 0xb02022, 0, 0.12, 0.5),
  ]);
}

/** The pulka's cord: 1 m up its own +Y from its origin, stretched and pointed by `lay`. */
function cordOf(p: Props): Mesh {
  return p.solid([p.part(cyl(0.006, 0.006, 1, 4), 0x2a2a2a, 0, 0.5, 0)]);
}

const UP = new Vector3(0, 1, 0);
const q1 = new Quaternion();
const along = new Vector3();
/** Lays a cord from one point to another. */
function lay(cord: Mesh, from: Vector3, to: Vector3): void {
  along.subVectors(to, from);
  const len = Math.max(along.length(), 0.01);
  cord.position.copy(from);
  cord.quaternion.copy(q1.setFromUnitVectors(UP, along.multiplyScalar(1 / len)));
  cord.scale.set(1, len, 1);
}

export const sled: MomentBuilder = async (c) => {
  const W = DO.sled;
  const ground = groundOf(c);
  const p = propsOf(c);
  const me = c.place.actors[0];
  const keys = keysOf(c);
  const TOP = DESIGN.sledTop;
  const FOOT = DESIGN.sledFoot;
  /** The furthest it can run past the foot of the slope. */
  const RUN_OUT = 6;
  /** Down the slope is north: the pulka points that way, waiting at the top. */
  const DOWN = Math.PI;
  const REST = { x: TOP.x + 1.5, z: TOP.z - 1.2 };
  const sledge = pulka(p);
  c.place.scene.add(sledge);
  const cord = cordOf(p);
  c.place.scene.add(cord);
  const nose = new Vector3();
  const end = new Vector3();
  const grip = new Vector3();
  /** The cord from the pulka's nose: to her hand when she has it, else lying slack in the snow ahead. */
  const string = (hand: Vector3 | null): void => {
    const fx = Math.sin(pos.yaw);
    const fz = Math.cos(pos.yaw);
    nose.set(pos.x + fx * 0.5, ground(pos.x + fx * 0.5, pos.z + fz * 0.5) + 0.13, pos.z + fz * 0.5);
    if (hand) end.copy(hand);
    else end.set(pos.x + fx * 1.3, ground(pos.x + fx * 1.3, pos.z + fz * 1.3) + 0.01, pos.z + fz * 1.3);
    lay(cord, nose, end);
  };
  const at = new Vector3();
  const pos = { x: REST.x, z: REST.z, yaw: DOWN };
  let speed = 0;
  let towing = false;
  let riding = false;
  /** Her right hand is on the cord, by this story's doing. */
  let gripped = false;
  const homes = new Homes(c.stage.camera);
  const put = (): void => {
    sledge.position.set(pos.x, ground(pos.x, pos.z), pos.z);
    // Tilted with the slope under it.
    const fx = Math.sin(pos.yaw);
    const fz = Math.cos(pos.yaw);
    const pitch = Math.atan2(ground(pos.x + fx * 0.5, pos.z + fz * 0.5) - ground(pos.x - fx * 0.5, pos.z - fz * 0.5), 1);
    sledge.rotation.set(-pitch, pos.yaw, 0, 'YXZ');
    if (!towing) string(null);
  };
  put();
  const seat = (fade: number): void => {
    me.person.place(pos.x, pos.z, pos.yaw);
    me.person.seat = seatPose({ x: pos.x, y: ground(pos.x, pos.z) + 0.14, z: pos.z, yaw: pos.yaw, kind: 'step' }, 'f_sit_chair_idle_neutral_01', fade, ground);
  };

  return {
    id: 'do-sled', title: W.title, notice: W.notice, beats: ['sth-day', 'sth-blue'],
    at: () => at.set(pos.x, ground(pos.x, pos.z), pos.z), radius: 3, repeat: true, actors: [], endings: {},
    get leave() { return riding || towing ? Infinity : 10; },
    run: async (s) => {
      const st = storyState(c.place);
      let go = '' as '' | 'sit' | 'pull';
      const sit = s.prompt({ id: 'sit', prompt: W.sit, at: () => v1.set(pos.x, ground(pos.x, pos.z) + 0.3, pos.z).clone(), reach: 1.8, run: () => { go = 'sit'; } });
      const pull = s.prompt({ id: 'pull', prompt: W.pull, at: () => v1.set(pos.x - Math.sin(pos.yaw) * 0.95, ground(pos.x, pos.z) + 0.3, pos.z - Math.cos(pos.yaw) * 0.95).clone(), reach: 1.6, run: () => { go = 'pull'; } });
      try {
        await s.time.until(() => go !== '', 1e9);
        sit();
        pull();
        if (go === 'sit') {
          await lend(c, s, async (loan) => {
            const stand = { x: pos.x - Math.sin(pos.yaw) * 0.6, z: pos.z - Math.cos(pos.yaw) * 0.6, yaw: pos.yaw };
            if (!(await loan.walkTo(stand, v1.set(pos.x, ground(pos.x, pos.z), pos.z))) || loan.left()) return;
            keys.flush();
            st.seated = true;
            riding = true;
            seat(0.35);
            quiet(s.think(W.help));
            await s.time.wait(0.6);
            // It runs by itself: down the slope's fall, A/D lean it across, S drags the heels, E gets off.
            speed = 0.6;
            let t = 0;
            await frames(s, (dt) => {
              t += dt;
              const fx = Math.sin(pos.yaw);
              const fz = Math.cos(pos.yaw);
              const fall = (ground(pos.x - fx * 0.5, pos.z - fz * 0.5) - ground(pos.x + fx * 0.5, pos.z + fz * 0.5));
              const brake = keys.held('KeyS') || keys.held('ArrowDown');
              // Past the foot of the slope the snow is trodden flat and she digs her heels in: it
              // runs out within a few metres there, well short of the quay and its water.
              const past = Math.max(0, FOOT.z - pos.z);
              speed += (9.8 * Math.sin(Math.atan(fall)) - 0.9 - (brake ? 3.2 : 0) - 0.02 * speed * speed - (past > 0 ? 2.5 + past : 0)) * dt;
              speed = Math.max(0, Math.min(speed, 9));
              const lean = (keys.held('KeyA') || keys.held('ArrowLeft') ? 1 : 0) - (keys.held('KeyD') || keys.held('ArrowRight') ? 1 : 0);
              pos.yaw += lean * 0.5 * dt * Math.min(speed, 3) / 3;
              const nx = Math.min(Math.max(pos.x + Math.sin(pos.yaw) * speed * dt, 22), 82);
              const nz = Math.max(pos.z + Math.cos(pos.yaw) * speed * dt, FOOT.z - RUN_OUT);
              // Into a tree, a bench, a wall: it stops against it instead of passing through.
              if (me.walker.world.isFree(nx, nz, 0.35)) { pos.x = nx; pos.z = nz; } else speed = 0;
              if (pos.z <= FOOT.z - RUN_OUT) speed = 0;
              put();
              seat(0);
              // Stopped on the flat at the bottom, or got off.
              return (t > 2 && speed < 0.05) || keys.pressed('KeyE') || t > 30;
            });
            speed = 0;
            me.person.seat = null;
            // Up onto her feet beside it (its right, else its left, else behind it), never in it.
            const sides = [[Math.cos(pos.yaw) * 0.6, -Math.sin(pos.yaw) * 0.6], [-Math.cos(pos.yaw) * 0.6, Math.sin(pos.yaw) * 0.6], [-Math.sin(pos.yaw) * 0.9, -Math.cos(pos.yaw) * 0.9]];
            const off = sides.find(([dx, dz]) => me.walker.world.isFree(pos.x + dx, pos.z + dz, 0.25)) ?? sides[0];
            me.person.place(pos.x + off[0], pos.z + off[1], pos.yaw);
            st.seated = false;
            riding = false;
          });
          return null;
        }
        // By its cord, back up the slope while she walks: it comes along behind her.
        towing = true;
        const leave = s.prompt({ id: 'leave', prompt: W.leave, at: () => v1.set(pos.x, ground(pos.x, pos.z) + 0.3, pos.z).clone(), reach: 2.2, run: () => { towing = false; } });
        await s.time.until(() => !towing || flat(pos, REST) < 1.6, 1e9);
        leave();
        if (towing && flat(pos, REST) < 1.6) { pos.x = REST.x; pos.z = REST.z; pos.yaw = DOWN; put(); }
        towing = false;
        return null;
      } finally {
        sit();
        pull();
        towing = false;
        put();
        if (riding) { me.person.seat = null; st.seated = false; riding = false; }
      }
    },
    update: () => {
      homes.update();
      if (towing) {
        // 1.6 m of cord behind her right hand; the pulka slides after it, nose first.
        const q = me.person.position;
        const d = flat(pos, q);
        if (d > 1.6) {
          const k = (d - 1.6) / d;
          pos.x += (q.x - pos.x) * k;
          pos.z += (q.z - pos.z) * k;
          pos.yaw = Math.atan2(q.x - pos.x, q.z - pos.z);
          put();
        }
        palmOn(me.person, 'R', v1.set(q.x - Math.sin(me.person.yaw) * 0.12, q.y + 0.78, q.z - Math.cos(me.person.yaw) * 0.12), v2.set(0, -1, 0), v3.set(-Math.sin(me.person.yaw), 0, -Math.cos(me.person.yaw)), 'wrap', 1);
        // The cord runs up to where her hand really is.
        me.person.object.updateMatrixWorld(true);
        string(grip.setFromMatrixPosition(me.person.right.palmWorld(m1)));
        gripped = true;
      } else if (gripped) {
        // Her hand handed back once, when she lets go of the cord: not every frame, or it would
        // take the arm from any other story that has her hand on something (the cordon's tape).
        gripped = false;
        palmOn(me.person, 'R', v1, v2, v3, 'relaxed', 0);
      }
      // Left somewhere down the slope, it is back at the top once nobody is looking.
      if (!towing && !riding && flat(pos, REST) > 2 && flat(me.person.position, pos) > 30 && !homes.sees(v1.set(pos.x, ground(pos.x, pos.z), pos.z))) {
        pos.x = REST.x; pos.z = REST.z; pos.yaw = DOWN; put();
      }
    },
    reset: () => {
      towing = false;
      if (riding) { me.person.seat = null; riding = false; storyState(c.place).seated = false; }
      if (gripped) { gripped = false; palmOn(me.person, 'R', v1, v2, v3, 'relaxed', 0); }
      pos.x = REST.x; pos.z = REST.z; pos.yaw = DOWN; speed = 0;
      put();
    },
  };
};

// ---------------------------------------------------------------- skates

/** What Saga wears (design 3.1), and the same with the hire skates on. */
const OUTFIT = { wear: ['coat', 'scarf', 'bobble-beanie', 'mittens'], colour: { coat: 0x2f3a4a, scarf: 0xc8372d, 'bobble-beanie': 0xe8e0d0, mittens: 0xc8372d } } as const;

/**
 * Skates on at once, as if laced at the bench: for the checks (a moment met on the ice, as a
 * player would have come to it). Nothing in play calls this.
 */
export async function laceForCheck(c: Parameters<MomentBuilder>[0]): Promise<void> {
  const st = storyState(c.place);
  if (st.skates.on) return;
  const w = worldOf(c);
  const d = w ? await w.dress({ wear: [...OUTFIT.wear, 'skates'], colour: OUTFIT.colour } as never).catch(() => null) : null;
  st.skates.lift = d?.lift ?? 0;
  st.skates.on = true;
}

/** A pair of hire skates tied by their laces: black boots, steel blades, a number tag. Held by the knot. */
function skatePair(p: Props): ItemSpec {
  const parts = [] as ReturnType<Props['part']>[];
  for (const sx of [-0.05, 0.05]) {
    parts.push(p.part(box(0.08, 0.17, 0.1), 0x18181a, sx, -0.2, 0.01));
    parts.push(p.part(box(0.08, 0.07, 0.24), 0x18181a, sx, -0.31, 0.06));
    parts.push(p.part(box(0.012, 0.05, 0.3), 0xc8ccd0, sx, -0.37, 0.06));
    parts.push(p.part(box(0.01, 0.12, 0.01), 0xe8e0d0, sx * 0.5, -0.08, 0));
  }
  parts.push(p.part(box(0.04, 0.05, 0.005), 0xe2b13c, 0, -0.14, 0.065));
  return {
    id: 'hire-skates', object: solidGroup(p, parts), zoom: 30,
    shape: { kind: 'box', min: [-0.1, -0.4, -0.06], max: [0.1, 0, 0.21] },
    main: grip([0, -0.01, 0], [0, 0.1, -1], [-1, 0, 0], 'mug', [1, 0, 0]),
    inspect: { right: 0.06, up: -0.02, forward: 0.3, pitch: 0, yaw: -0.4 },
    carry: { right: 0.18, up: -0.12, forward: 0.22, pitch: 0, yaw: -0.4 },
  };
}
const SKATES_TAKE = grip([0, -0.01, 0], [0, 0.1, 1], [1, 0, 0], 'mug', [-1, 0, 0]);
const SKATES_HELD = { right: 0.18, up: -0.12, forward: 0.24, pitch: 0, yaw: Math.PI - 0.4 };

export const skates: MomentBuilder = async (c) => {
  const W = DO.skate;
  const me = c.place.actors[0];
  const ground = groundOf(c);
  const WINDOW = DESIGN.hire;
  // The attendant behind the hatch, who hands the skates over the counter.
  // Up against the hatch and straight across from whoever is at it, so what he holds out can be taken.
  const KEEP = { x: WINDOW.x + 0.5, z: WINDOW.z + 0.15, yaw: -Math.PI / 2 };
  const keeper = await dressedSomeone(c, winter('town_b', ['coat', 'scarf', 'beanie', 'apron'], { coat: 0x2f4a3b, scarf: 0xe8e0d0, beanie: 0xc8372d, apron: 0x3a2a20 }), KEEP);
  keeper.person.ground = ground;
  standStill(keeper);
  const p = propsOf(c);
  const pair = prop(c.place.scene, skatePair(p), KEEP.x, -50, KEEP.z);
  pair.object.visible = false;
  const keeperHome = new Homes(c.stage.camera);
  keeperHome.add(keeper, KEEP, () => keeper.home());
  const keeperGaze = new Gaze();
  /** The hire bench's first seat, facing the rink (west). */
  const BENCH = { x: DESIGN.hireBench.x, z: DESIGN.hireBench.z - 0.5, yaw: -Math.PI / 2 };
  let hands = 0;
  let tying = false;
  /** On the hire bench, by this story's doing. Skating holds a seat of its own, which is not ours to end. */
  let benched = false;
  const sit = (fade: number): void => {
    benched = true;
    me.person.place(BENCH.x + Math.sin(BENCH.yaw) * 0.3, BENCH.z, BENCH.yaw);
    me.person.seat = seatPose({ x: BENCH.x, y: ground(BENCH.x, BENCH.z) + 0.45, z: BENCH.z, yaw: BENCH.yaw, kind: 'bench' }, 'f_sit_chair_idle_neutral_01', fade, ground);
  };
  const stand = (): void => {
    if (!benched) return;
    benched = false;
    me.person.seat = null;
    me.person.place(BENCH.x + Math.sin(BENCH.yaw) * 0.55, BENCH.z + Math.cos(BENCH.yaw) * 0.55, BENCH.yaw);
  };
  /** Hands down to the boots: the one bow in the place, and it has its reason. */
  const tie = async (s: MomentStage, seconds: number): Promise<void> => {
    tying = true;
    for (let i = 0; i < seconds * 2; i++) { s.sound('touch', me.person.position); await s.time.wait(0.5); }
    tying = false;
  };
  /** The skates are on her feet (whatever the stretch's own state says after a restart). */
  let wearing = false;
  const dress = async (on: boolean): Promise<number> => {
    const w = worldOf(c);
    wearing = on;
    if (!w) return 0;
    const d = await w.dress({ wear: on ? [...OUTFIT.wear, 'skates'] : [...OUTFIT.wear], colour: OUTFIT.colour } as never).catch(() => null);
    return d?.lift ?? 0;
  };

  return {
    id: 'do-skates', title: W.title, notice: W.notice, beats: ['sth-day', 'sth-blue', 'sth-night'],
    at: () => v1.set(WINDOW.x, ground(WINDOW.x, WINDOW.z), WINDOW.z).clone(), radius: 5, repeat: true, actors: [keeper], endings: {},
    leave: 12,
    run: async (s) => {
      const st = storyState(c.place);
      let go = '' as '' | 'on' | 'off';
      const borrowIt = !st.skates.on ? s.prompt({ id: 'borrow', prompt: W.borrow, at: new Vector3(WINDOW.x, ground(WINDOW.x, WINDOW.z) + 1.2, WINDOW.z), reach: 2, run: () => { go = 'on'; } }) : () => {};
      const offIt = s.prompt({ id: 'off', prompt: W.off, at: () => v1.set(BENCH.x, ground(BENCH.x, BENCH.z) + 0.5, BENCH.z).clone(), reach: 1.8, run: () => { if (st.skates.on) go = 'off'; } });
      try {
        await s.time.until(() => go !== '', 1e9);
        borrowIt();
        offIt();
        await lend(c, s, async (loan) => {
          if (go === 'on') {
            const at = new Vector3(WINDOW.x, ground(WINDOW.x, WINDOW.z) + 1.1, WINDOW.z);
            if (!(await loan.walkTo({ x: WINDOW.x - 0.6, z: WINDOW.z, yaw: Math.PI / 2 }, at)) || loan.left()) return;
            s.sound('card', at);
            // A pair off the shelf, held out over the counter by the laces; she takes them.
            keeperGaze.set(keeper, me);
            await holdNow(keeper, pair, { right: 0.06, up: 0.12, forward: 0.5, pitch: 0 });
            await me.hands.receive(keeper.hands, 'R', SKATES_TAKE, SKATES_HELD).catch(() => {});
            keeperGaze.set(keeper, null);
            if (me.hands.held === pair) s.carry(pair);
            await s.time.wait(0.4);
          }
          if (!(await loan.walkTo({ x: BENCH.x + Math.sin(BENCH.yaw) * 0.55, z: BENCH.z + Math.cos(BENCH.yaw) * 0.55, yaw: BENCH.yaw }, v1.set(BENCH.x, ground(BENCH.x, BENCH.z) + 0.45, BENCH.z).clone())) || loan.left()) return;
          sit(0.4);
          // Out of her hand and onto her feet: the pair she carried is the pair she laces.
          if (me.hands.item === pair) { me.hands.detach(); s.carry(null); }
          recall(pair, [me.hands, keeper.hands]);
          pair.object.visible = false;
          await s.time.wait(0.7);
          await tie(s, go === 'on' ? 3 : 2);
          const lift = await dress(go === 'on');
          st.skates.lift = lift;
          st.skates.on = go === 'on';
          await s.time.wait(0.3);
          stand();
          if (go === 'on') quiet(s.think(W.tie));
        });
        return null;
      } finally {
        borrowIt();
        offIt();
        tying = false;
        keeperGaze.clear();
        if (me.hands.item === pair) { me.hands.detach(); s.carry(null); }
        recall(pair, [me.hands, keeper.hands]);
        pair.object.visible = false;
        // Only off the bench: walking out of reach on the ice ends this too, and she is skating then.
        stand();
      }
    },
    update: (dt) => {
      keeperHome.update();
      keeperGaze.update();
      hideUnseen(c.stage.camera, [keeper]);
      // Borrowed skates do not leave the rink: walked well away from the ice and the hut in them
      // (or after a restart that forgot them), they are back on their hook and her boots on her feet.
      const st = storyState(c.place);
      if (wearing && !tying && !benched) {
        const q = me.person.position;
        const off = Math.max(RINK.x0 - 9 - q.x, q.x - (RINK.x1 + 16), RINK.z0 - 9 - q.z, q.z - (RINK.z1 + 9));
        if (off > 0 || !st.skates.on) { st.skates.on = false; st.skates.lift = 0; void dress(false); }
      }
      hands = ease(hands, tying, dt, 3);
      if (hands > 0 || tying) {
        // Seated, both hands at the boots' laces in front of the bench.
        const q = me.person;
        const fx = Math.sin(q.yaw);
        const fz = Math.cos(q.yaw);
        const y = ground(q.position.x, q.position.z) + 0.2;
        for (const [side, k] of [['L', 1], ['R', -1]] as const) {
          v1.set(q.position.x + fx * 0.45 + fz * k * 0.11, y, q.position.z + fz * 0.45 - fx * k * 0.11);
          palmOn(q, side, v1, v2.set(fx, -0.6, fz), v3.set(-fz * k, 0, fx * k), 'wrap', hands);
        }
      }
    },
    reset: () => {
      tying = false;
      benched = false;
      hands = 0;
      keeperGaze.clear();
      if (me.hands.item === pair) me.hands.detach();
      recall(pair, [me.hands, keeper.hands]);
      pair.object.visible = false;
      keeper.hands.reset();
      keeperHome.later(keeper);
      palmOn(me.person, 'L', v1, v2, v3, 'relaxed', 0);
      palmOn(me.person, 'R', v1, v2, v3, 'relaxed', 0);
    },
  };
};

// ---------------------------------------------------------------- a picture

export const picture: MomentBuilder = async (c) => {
  const m: Moment = cameraActivity(c, {
    spots: VIEWS, ground: groundOf(c), keys: keysOf(c), keep: c.keep,
    moment: { id: 'do-camera', title: DO.camera.title, notice: DO.camera.notice, beats: ['sth-day', 'sth-blue', 'sth-night'] },
  });
  return m;
};

export const THING_SPOTS = { fires: FIRES, rim: RIM };
