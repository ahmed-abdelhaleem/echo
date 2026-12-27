import { BoxGeometry, Matrix4, Vector3 } from 'three';
import { keepOutOfCrowd } from '../places/town-life';
import { groundAt, SPOTS } from '../places/town-plan';
import type { MomentBuilder, MomentStage } from '../play/moment';
import { silence, someone, whenFree } from './common';
import { flat, Gaze, giveWay, hideFar, holdNow, Homes, part, pocket, prop, recall, roll, ROLL_HELD, ROLL_TAKE, solid, tray, walk, yawTo } from './props-kit';

/** Fenwick's door, and the trolley of trays at the kerb beside it. */
const DOOR = { x: SPOTS.bakery.x, z: -2.3 };
const TROLLEY = { x: SPOTS.bakery.x + 2.4, z: -0.6 };
const TOP = 0.86;
const BITE = { right: 0.02, up: 0.22, forward: 0.14, pitch: -0.4 };
/** The roll kept at his chest, elbow bent, until somebody is close enough to take it. */
export const ROLL_CHEST = { right: 0.07, up: -0.06, forward: 0.24, pitch: 0 };
/** Held out to a hand within reach. */
export const ROLL_OUT = { right: 0.08, up: -0.12, forward: 0.42, pitch: 0 };
/** Within this many metres the roll is held out; it comes back in past REACH_BACK. */
export const REACH = 1.3;
const REACH_BACK = 1.8;

/**
 * Past midnight the baker carries the first trays in. A warm roll is offered; talk with
 * him through the open door, take it and eat it walking, or walk on.
 */
export const lateBaker: MomentBuilder = async (c) => {
  keepOutOfCrowd('town_c');
  const START = { x: TROLLEY.x - 0.7, z: TROLLEY.z, yaw: Math.PI / 2 };
  const hal = await someone(c, 'town_c', START);
  const y = groundAt(TROLLEY.x, TROLLEY.z);
  // A steel trolley with a stack of trays; the top tray is the one he carries.
  const trolley = solid([
    part(new BoxGeometry(0.7, 0.03, 0.5), 0x9aa0a6, 0, TOP - 0.2), part(new BoxGeometry(0.7, 0.03, 0.5), 0x9aa0a6, 0, 0.25),
    ...[[-0.33, -0.23], [0.33, -0.23], [-0.33, 0.23], [0.33, 0.23]].map(([x, z]) => part(new BoxGeometry(0.03, TOP - 0.05, 0.03), 0x8a9096, x, (TOP - 0.05) / 2, z)),
  ]);
  trolley.position.set(TROLLEY.x, y, TROLLEY.z);
  c.place.scene.add(trolley);
  c.place.world.box('bakery trolley', TROLLEY.x, TROLLEY.z, 0.75, 0.55, { y1: y + 1 });
  const stack = tray();
  stack.scale.set(1, 3, 1);
  stack.position.set(TROLLEY.x, y + TOP - 0.18, TROLLEY.z);
  const carried = tray();
  c.place.scene.add(stack, carried);
  const bun = prop(c.place.scene, roll(), TROLLEY.x, -40, TROLLEY.z);
  bun.object.visible = false;
  const gaze = new Gaze();
  const camera = c.stage.camera.position;
  const me = c.place.actors[0];
  giveWay([hal], me);
  const homes = new Homes(c.stage.camera);
  homes.add(hal, START, () => { hal.home(); hal.person.object.visible = true; });
  const v = new Vector3();
  const holds = (): boolean => me.hands.item === bun;
  let last: MomentStage | null = null;
  /** 0 nothing in hand, 1 carrying a tray in front of him. */
  let holding = 0;
  let pause = false;

  /**
   * He carries trays in, one after another, whether or not anyone stops: a little loop run
   * from update, since the story's own clock only runs while somebody is there.
   */
  let step: 'fetch' | 'lift' | 'carry' | 'rack' = 'fetch';
  let clock = 0;
  const work = (dt: number): void => {
    // Stopped to talk, but a tray already in his hands goes onto the rack first.
    if (pause && holding === 0 && step !== 'rack') return;
    // On his way back to the trolley after a reset.
    if (homes.waiting(hal)) return;
    clock -= dt;
    if (hal.walker.busy || clock > 0) return;
    if (step === 'fetch') {
      if (flat(hal.person.position, { x: TROLLEY.x - 0.85, z: TROLLEY.z }) > 0.3) { void walk(hal, { x: TROLLEY.x - 0.85, z: TROLLEY.z, yaw: Math.PI / 2 }, 1.1); return; }
      step = 'lift';
      clock = 0.6;
    } else if (step === 'lift') {
      holding = 1;
      step = 'carry';
    } else if (step === 'carry') {
      if (flat(hal.person.position, { x: DOOR.x, z: DOOR.z + 0.4 }) > 0.3) { void walk(hal, { x: DOOR.x, z: DOOR.z + 0.4, yaw: Math.PI }, 0.9); return; }
      // Onto the rack just inside the door.
      step = 'rack';
      clock = 1.4;
    } else {
      holding = 0;
      step = 'fetch';
      clock = 0.8;
    }
  };

  const chat = async (s: MomentStage): Promise<string | null> => {
    const p = s.player;
    let answer: string | null = null;
    // He looks up when someone comes close, or has been standing about a little while.
    let about = 0;
    const looks = (): boolean => s.distance(hal.person.position) < 9 || about > 8;
    void s.time.run(60, (_k, dt) => { if (s.distance(hal.person.position) < 13) about += dt; }).catch(() => {});
    if (!(await s.time.until(looks, 60).then(looks))) return null;
    // Never over somebody else: a phone call or another neighbour finishes first.
    if (!(await whenFree(s, () => hal.person.position, 13))) return null;
    pause = true;
    await s.time.until(() => holding === 0, 12);
    holding = 0;
    step = 'fetch';
    gaze.set(hal, p);
    await s.say(hal, 'Hal', 'You\'re up late. Or I\'m up early. Hard to say at this hour.');
    // A roll from the stack, held out.
    hal.walker.cancel();
    await walk(hal, { x: TROLLEY.x - 0.85, z: TROLLEY.z + 0.1, yaw: yawTo({ x: TROLLEY.x - 0.85, z: TROLLEY.z }, p.person.position) }, 1);
    await holdNow(hal, bun, ROLL_CHEST);
    await s.say(hal, 'Hal', 'Here. First of the night. Tell me if it\'s any good.');
    let took = false;
    // At his chest until she comes within reach, then held out; back in if she steps away.
    // One move at a time: a new one only starts once the last has arrived.
    let out = false;
    let moving: Promise<void> | null = null;
    const reachTo = (want: boolean): Promise<void> => {
      if (moving || want === out || hal.hands.item !== bun) return moving ?? Promise.resolve();
      out = want;
      const m = hal.hands.moveTo(want ? ROLL_OUT : ROLL_CHEST, { seconds: want ? 0.55 : 0.7 }).catch(() => {}).finally(() => { if (moving === m) moving = null; });
      moving = m;
      return m;
    };
    let giving = false;
    /** The roll changing hands: what follows waits for it. */
    let taking: Promise<void> | null = null;
    void s.time.run(1e9, () => {
      if (giving || took || hal.hands.item !== bun) return;
      const d = s.distance(hal.person.position);
      if (d < REACH) void reachTo(true);
      else if (d > REACH_BACK) void reachTo(false);
    }).catch(() => {});
    const give = s.prompt({
      id: 'take', prompt: 'Take the roll', at: () => bun.position(v), reach: 1.6,
      run: async () => {
        if (took) return;
        took = true;
        await (taking = s.borrow(async (loan) => {
          if (!(await loan.walkTo({ x: hal.person.position.x + Math.sin(hal.person.yaw) * 0.8, z: hal.person.position.z + Math.cos(hal.person.yaw) * 0.8, yaw: hal.person.yaw + Math.PI }, bun.position(v)))) { took = false; return; }
          giving = true;
          await moving;
          await reachTo(true);
          giving = false;
          await p.hands.receive(hal.hands, 'R', ROLL_TAKE, ROLL_HELD);
          s.carry(bun);
          answer = 'roll';
        }).then(() => {}));
        // Busy elsewhere, or broke off on the way: it can still be taken.
        if (!holds()) { took = false; giving = false; }
      },
    });
    const quiet = silence(s, hal.person.position, 16, 8);
    const said = await s.offer([
      { id: 'early', label: '"Do you always start this early?"' },
      { id: 'smell', label: '"It smells like the whole street is warm."' },
    ], () => took || quiet());
    if (said === 'early') { answer ??= 'talked'; await s.say(hal, 'Hal', 'Since I was fifteen. My dad, his dad. The bread doesn\'t care what time it is.'); }
    if (said === 'smell') { answer ??= 'talked'; await s.say(hal, 'Hal', 'That\'s the idea. Half the street wakes up hungry and blames me.'); }
    await s.time.until(() => took || s.distance(hal.person.position) > 10, 20);
    if (taking) await taking;
    give();
    if (!took) {
      // Back on the stack for the morning.
      await hal.hands.moveTo({ right: 0.1, up: -0.3, forward: 0.4, pitch: 0 }, { seconds: 0.5 });
      recall(bun, [hal.hands]);
      bun.object.visible = false;
      hal.hands.reset();
    }
    if (took && p.hands.item === bun) await s.say(hal, 'Hal', 'Careful, it\'s hot in the middle.');
    gaze.clear();
    pause = false;
    if (!holds()) return answer;
    // Eaten on the way, a bite at a time, without stopping for it.
    const shape = bun.object.children[0];
    let bites = 0;
    while (bites < 3 && holds()) {
      await s.time.wait(bites === 0 ? 2.5 : 4.5);
      if (!holds()) break;
      await me.hands.moveTo(BITE, { seconds: 0.55 });
      await s.time.wait(0.7);
      if (!holds()) break;
      bites++;
      shape.scale.setScalar(1 - bites * 0.22);
      if (bites < 3) await me.hands.moveTo(bun.spec.carry, { seconds: 0.5 });
    }
    if (holds()) {
      // The last bite: nothing left but the napkin, folded into a pocket.
      await pocket(me, bun);
      s.carry(null);
      if (bites >= 3) void s.think('Gone. It was good.').catch(() => {});
    }
    shape.scale.setScalar(1);
    return answer;
  };

  return {
    id: 'late-baker', title: 'The baker at Fenwick\'s', notice: 'The bakery door stands open, warm light on the pavement. A man carries trays in.',
    beats: ['late'], at: new Vector3(DOOR.x + 1, 0, 0), radius: 13, actors: [hal],
    // A roll being eaten goes along with the player.
    get leave() { return holds() ? Infinity : 25; },
    endings: {
      roll: { title: 'You took a warm roll from the baker', text: 'Hal gave you a roll off the first tray of the night, and you ate it walking.' },
      talked: { title: 'You talked with the baker', text: 'You stopped at Fenwick\'s past midnight and talked with Hal at the open door.' },
    },
    run: async (s) => {
      last = s;
      await homes.ready(s);
      try { return await chat(s); } finally {
        // Left part way: the roll goes back on the stack and he goes back to his trays.
        if (hal.hands.item === bun) { hal.hands.reset(); recall(bun, []); bun.object.visible = false; }
        gaze.clear();
        pause = false;
      }
    },
    update: (dt) => {
      homes.update();
      work(dt);
      gaze.update();
      hideFar([hal], camera);
      carried.visible = holding === 1 && hal.person.object.visible;
      stack.visible = flat(stack.position, camera) < 90;
      if (holding) {
        // The tray at his chest, both hands on its rims.
        const hp = hal.person.position;
        const fx = Math.sin(hal.person.yaw);
        const fz = Math.cos(hal.person.yaw);
        carried.position.set(hp.x + fx * 0.38, hp.y + 1.02, hp.z + fz * 0.38);
        carried.rotation.set(0, hal.person.yaw, 0);
        carried.updateMatrixWorld(true);
        // Palms up under the two short ends, fingers pointing forward.
        fwd.set(fx, 0, fz);
        for (const side of ['L', 'R'] as const) {
          const k = side === 'R' ? -1 : 1;
          const arm = hal.person.arms[side];
          edge.set(carried.position.x + fz * 0.27 * k, carried.position.y - 0.02, carried.position.z - fx * 0.27 * k);
          writePalm(arm.palm, edge, fwd, UP);
          arm.weight = 1;
          arm.fingerWeight = 1;
        }
      } else for (const side of ['L', 'R'] as const) { const arm = hal.person.arms[side]; if (!hal.hands.item && arm.weight > 0) { arm.weight = Math.max(0, arm.weight - 0.08); arm.fingerWeight = arm.weight; } }
    },
    reset: () => {
      holding = 0;
      step = 'fetch';
      clock = 0;
      pause = false;
      gaze.clear();
      if (last && me.hands.item === bun) last.carry(null);
      recall(bun, [hal.hands, me.hands]);
      bun.object.visible = false;
      bun.object.children[0].scale.setScalar(1);
      hal.hands.reset();
      homes.later(hal);
      carried.visible = false;
    },
  };
};

const UP = new Vector3(0, 1, 0);
const fwd = new Vector3();
const edge = new Vector3();
const side = new Vector3();
/** palmAt without the allocation: x = along × palm, y = along, z = palm. */
function writePalm(out: Matrix4, at: Vector3, along: Vector3, palm: Vector3): void {
  side.crossVectors(along, palm);
  out.makeBasis(side, along, palm).setPosition(at);
}
