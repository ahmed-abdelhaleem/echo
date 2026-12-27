import { Matrix4, Vector3 } from 'three';
import { keepOutOfCrowd } from '../places/town-life';
import type { MomentBuilder, MomentStage } from '../play/moment';
import { someone } from './common';
import { before, Errand, face, flat, floorAt, Gaze, giveWay, hideFar, Homes, pickUpWith, pocket, prop, recall, rest, walk, wallet as walletSpec, WALLET_HELD, WALLET_TAKE } from './props-kit';

/** Where it falls, on the square west of the fountain, and where Ines is going. */
const DROP = { x: 19, z: 21 };
const START = { x: 12.5, z: 19.4, yaw: Math.PI / 2 };
const ROUTE = [{ x: 19.4, z: 21.1 }, { x: 31, z: 30 }, { x: 30, z: 46 }, { x: 52, z: 57.5 }, { x: 88, z: 58.6, yaw: Math.PI }];
/** Places a found thing can be left for someone to ask after it. */
const KIOSK = { x: 50.75, y: 1.05, z: 20.0, stand: { x: 49.9, z: 20.0, yaw: Math.PI / 2 } };
const STALL = { x: 21.2, y: 0.98, z: 36.35, stand: { x: 21.2, z: 35.4, yaw: 0 } };

/**
 * A tourist drops her wallet on the square and walks on. It can be picked up and taken
 * after her, looked into for a name, left at the kiosk or a stall, or left lying.
 */
export const wallet: MomentBuilder = async (c) => {
  keepOutOfCrowd('tourist');
  const ines = await someone(c, 'tourist', START);
  const me = c.place.actors[0];
  const item = prop(c.place.scene, walletSpec(), DROP.x, -50, DROP.z);
  item.object.visible = false;
  const gaze = new Gaze();
  const errand = new Errand(ines);
  const homes = new Homes(c.stage.camera);
  homes.add(ines, START, () => { ines.home(); ines.person.object.visible = true; });
  giveWay([ines], me);
  const camera = c.stage.camera.position;
  let carried = false;
  let last: MomentStage | null = null;
  /** Each run has its own number, so a walk from an old run cannot carry on after a reset. */
  let run = 0;
  let stopped = false;
  /** True while a run is going on; a walk that was called off must not start a pause. */
  let live = false;
  const here = new Vector3();
  const spot = (): Vector3 => (me.hands.item === item ? ines.person.position : item.position(here));
  const v = new Vector3();
  const ground = new Vector3();
  const nowhere = new Vector3(0, -50, -5000);
  const holds = (): boolean => me.hands.item === item;

  /** Leave it on a counter, palm down and fingers opening only once it rests there. */
  const leaveOn = async (s: MomentStage, at: typeof KIOSK): Promise<boolean> => {
    const ok = await s.borrow(async (loan) => {
      v.set(at.x, at.y, at.z);
      // Close enough to the counter that the back stays straight.
      if (!holds() || !(await loan.walkTo(me.walker.workSpot(at.stand, v, 'R'), v)) || loan.left() || !holds()) return false;
      await me.hands.putDown(new Matrix4().makeRotationY(at.stand.yaw).setPosition(at.x, at.y, at.z));
      s.carry(null);
      return true;
    });
    return !!ok;
  };

  /** Ines goes on with her afternoon instead of standing where she was stopped. */
  const onHerWay = (): void => { if (!homes.waiting(ines)) errand.go(ROUTE[ROUTE.length - 1], 1.1); };

  return {
    id: 'wallet', title: 'A dropped wallet', notice: 'A woman in a green top crosses the square, looking up at the buildings as she goes.',
    beats: ['afternoon'], at: spot, radius: 13, actors: [ines],
    // While the wallet is in the player's hand this goes along with them, so it can always be put down.
    get leave() { return holds() ? Infinity : 34; },
    endings: {
      returned: { title: 'You gave the wallet back', text: 'You went after Ines and put her wallet in her hand. She had not missed it yet.' },
      named: { title: 'You called her by name', text: 'You found Ines on a card inside the wallet and called after her until she turned.' },
      kiosk: { title: 'You handed the wallet in', text: 'You left the wallet at the kiosk on the square, where people come back to ask.' },
      stall: { title: 'You left the wallet with a stall', text: 'You put the wallet on a market counter for whoever came looking.' },
      lying: { title: 'You left the wallet where it fell', text: 'You saw a wallet drop on the square and walked on.' },
      set: { title: 'You set the wallet down again', text: 'You picked up a wallet from the square, carried it a while and set it down again.' },
    },
    run: async (s) => {
      last = s;
      await homes.ready(s);
      stopped = false;
      live = true;
      const p = s.player;
      try {
        // She walks past where it will fall; it slips from her coat pocket on the way.
        ines.person.play('f_walk_stroll_01', { loop: true, upperBody: true, fade: 0.5 });
        let going = walk(ines, ROUTE[0], 1.3);
        await s.time.until(() => flat(ines.person.position, DROP) < 0.7, 20);
        const from = ines.person.position;
        item.object.visible = true;
        rest(item, from.x - Math.cos(ines.person.yaw) * 0.2, from.y + 0.9, from.z + Math.sin(ines.person.yaw) * 0.2, ines.person.yaw);
        const top = item.object.position.clone();
        const floor = floorAt(top.x, top.z);
        await s.time.run(0.42, (k) => { item.object.position.y = top.y + (floor - top.y) * k * k; item.object.rotation.z = k * 0.3; item.object.updateMatrixWorld(true); });
        rest(item, top.x, floor, top.z, ines.person.yaw + 0.3);
        s.sound('tap', item.position(v));
        // Close enough to have seen it go.
        const saw = s.distance(item.position(v)) < 16;
        if (saw) void s.think('Something fell out of her pocket.').catch(() => {});
        const token = run;
        const mine = (): boolean => token === run && live && !stopped;
        void (async () => {
          await going;
          for (const r of ROUTE.slice(1)) {
            if (!mine()) return;
            going = walk(ines, r, 1.1);
            await going;
            // A sightseer: she stops at each corner to look about, once she is really there.
            if (mine() && flat(ines.person.position, r) < 1) { ines.person.play('f_idle_look_around_01', { fade: 0.4 }); await s.time.wait(3.5).catch(() => {}); }
          }
          if (mine()) ines.person.stopActs(0.6);
        })();

        let picked = false;
        let looked = false;
        let answer: string | null = null;
        const homeAt = item.position(new Vector3());
        const drop = s.prompt({
          id: 'pick', prompt: 'Pick up the wallet', at: () => (carried ? nowhere : item.position(v)), reach: 1.4,
          run: async () => {
            if (picked || carried) return;
            picked = true;
            if (await s.borrow((loan) => pickUpWith(s, loan, item))) carried = true;
            picked = false;
          },
        });
        s.mark(() => (carried ? ines.person.headPosition(v) : item.position(v)));
        // Holding it: put it down, take it somewhere, or go after her.
        const near = (x: number, z: number, r: number): boolean => Math.hypot(p.person.position.x - x, p.person.position.z - z) < r;
        const elsewhere = (): boolean => near(ines.person.position.x, ines.person.position.z, 2.4) || near(KIOSK.x, KIOSK.z, 2.2) || near(STALL.x, STALL.z, 2) || near(homeAt.x, homeAt.z, 1.4);
        const held: (() => void)[] = [];
        const holding = (): void => {
          held.push(s.prompt({
            id: 'give', prompt: 'Hand her the wallet', at: () => ines.person.position, reach: 2.2,
            run: async () => { if (await giveBack(s)) answer = looked ? 'named' : 'returned'; },
          }));
          held.push(s.prompt({ id: 'kiosk', prompt: 'Leave it at the kiosk', at: new Vector3(KIOSK.x, 1, KIOSK.z), reach: 2, run: async () => { if (await leaveOn(s, KIOSK)) answer = 'kiosk'; } }));
          held.push(s.prompt({ id: 'stall', prompt: 'Leave it on the counter', at: new Vector3(STALL.x, 1, STALL.z), reach: 1.8, run: async () => { if (await leaveOn(s, STALL)) answer = 'stall'; } }));
          held.push(s.prompt({ id: 'down', prompt: 'Put it back where it fell', at: homeAt, reach: 1.2, run: () => putDown(s, homeAt) }));
          // Anywhere else: on the ground just ahead. Hidden where another place to leave it is in reach.
          held.push(s.prompt({
            id: 'set', prompt: 'Put the wallet down', reach: 1.2,
            at: () => (elsewhere() ? nowhere : ground.set(p.person.position.x + Math.sin(p.person.yaw) * 0.5, 0, p.person.position.z + Math.cos(p.person.yaw) * 0.5)),
            run: () => putDown(s, null),
          }));
        };
        const putDown = async (st: MomentStage, at: Vector3 | null): Promise<void> => {
          await st.borrow(async (loan) => {
            if (!holds() || (at && !(await loan.walkTo({ x: at.x - 0.45, z: at.z, yaw: Math.PI / 2 }, at))) || !holds()) return;
            const yaw = p.person.yaw;
            const x = at ? at.x : p.person.position.x + Math.sin(yaw) * 0.42;
            const z = at ? at.z : p.person.position.z + Math.cos(yaw) * 0.42;
            await me.hands.putDown(at ? item.home.clone() : new Matrix4().makeRotationY(yaw + 0.4).setPosition(x, floorAt(x, z), z));
            st.carry(null);
          });
        };
        let calls = 0;
        const call = async (): Promise<void> => {
          calls++;
          s.sound('call', p.person.position);
          void s.say(p, 'Noor', 'Ines? Ines Marlow!').catch(() => {});
          if (flat(ines.person.position, p.person.position) > 32) return;
          stopped = true;
          errand.stop();
          ines.walker.cancel();
          await face(ines, p.person.position);
          gaze.set(ines, p);
          void s.say(ines, 'Ines', 'Me? Oh. Oh no, is that mine?').catch(() => {});
          await walk(ines, before(p, 0.9), 1.6);
        };
        /** Things to do with it in hand, offered as replies so E stays free for putting it down. */
        const asking = async (): Promise<void> => {
          while (answer === null) {
            await s.time.until(() => holds() && answer === null, 1e9);
            const can = !looked ? 'look' : calls < 3 && flat(ines.person.position, p.person.position) < 32 && !stopped ? 'call' : null;
            if (!can) { await s.time.wait(0.5); continue; }
            const said = await s.offer([can === 'look' ? { id: 'look', label: 'Look inside for a name' } : { id: 'call', label: 'Call out "Ines!"' }],
              () => !holds() || answer !== null || (can === 'call' && (stopped || flat(ines.person.position, p.person.position) > 32)));
            if (said === 'look') {
              looked = true;
              await s.borrow(async () => {
                await me.hands.moveTo(item.spec.inspect, { seconds: 0.7 });
                await s.think('A library card: Ines Marlow. A ferry ticket for six o\'clock.');
                await me.hands.moveTo(item.spec.carry, { seconds: 0.6 });
              });
            } else if (said === 'call') await call();
          }
        };
        void asking().catch(() => {});

        const giveBack = async (st: MomentStage): Promise<boolean> => {
          if (!holds()) return false;
          stopped = true;
          errand.stop();
          ines.walker.cancel();
          ines.person.stopActs(0.4);
          await face(ines, p.person.position);
          gaze.set(ines, p);
          const ok = await st.borrow(async (loan) => {
            if (!holds() || !(await loan.walkTo(before(ines, 0.75), ines.person.headPosition(v))) || loan.left() || !holds()) return false;
            await me.hands.moveTo({ right: 0.1, up: -0.22, forward: 0.42, pitch: 0.5 }, { seconds: 0.6 });
            await ines.hands.receive(me.hands, 'R', WALLET_TAKE, WALLET_HELD);
            st.carry(null);
            return true;
          });
          if (!ok) { stopped = false; onHerWay(); return false; }
          carried = false;
          await st.say(ines, 'Ines', 'My wallet? It was in my... I didn\'t even feel it go.');
          ines.person.nod();
          await st.say(ines, 'Ines', 'Thank you. Really. My ferry ticket is in there.');
          return true;
        };

        // Wait for whatever the player does with it, or for them to be long gone.
        while (answer === null) {
          await s.time.run(1 / 10);
          if (!carried && s.distance(item.position(v)) > 26) {
            const moved = flat(item.position(v), homeAt) > 2;
            answer = moved ? 'set' : saw ? 'lying' : null;
            break;
          }
          if (carried && !held.length) holding();
          if (carried && !holds() && ines.hands.item !== item) {
            // Put down somewhere: the prompts go with it.
            carried = false;
            for (const o of held.splice(0)) o();
          }
        }
        drop();
        for (const o of held) o();
        s.mark(null);
        if (answer === 'returned' || answer === 'named') {
          // Into her bag, and on she goes.
          await pocket(ines, item);
          ines.hands.reset();
          gaze.set(ines, null);
          ines.person.wave();
          await s.time.wait(1.2);
        }
        return answer;
      } finally {
        live = false;
        gaze.set(ines, null);
        // Left part way while it was passing hands: her clock has stopped, so it goes straight into her bag.
        if (ines.hands.item === item) { ines.hands.reset(); item.object.visible = false; }
        // Whatever happened, she carries on toward the harbour rather than freezing mid-step.
        if (!stopped || ines.hands.item === null) onHerWay();
      }
    },
    update: () => { gaze.update(); errand.update(); homes.update(); hideFar([ines], camera); },
    reset: () => {
      run++;
      live = false;
      errand.stop();
      stopped = false;
      carried = false;
      if (last?.player.hands.item === item) last.carry(null);
      recall(item, [ines.hands, ...(last ? [last.player.hands] : [])]);
      item.object.visible = false;
      gaze.clear();
      ines.hands.reset();
      homes.later(ines);
    },
  };
};
