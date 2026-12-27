import { redseaWorld } from '../../places/redsea';
import {
  BoxGeometry, BufferGeometry, DoubleSide, Float32BufferAttribute, Line, LineBasicMaterial, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Vector3,
} from 'three';
import { seatAt, SeatBook } from '../../open/seats';
import type { Moment, MomentBuilder, MomentStage } from '../../play/moment';
import { ballActivity } from '../shared/ball';
import { cameraActivity } from '../shared/camera';
import { quiet, Gaze } from '../shared/kit';
import { BLOCKS } from '../../places/redsea/plan';
import {
  Alongside, clip, flat, giveRoom, GLASS_HELD, GLASS_TAKE, groundOf, holdNow, Homes, juiceGlass, mask, person, prop, recall, release, shared, SIP, spool, SPOOL_HELD, SPOOL_TAKE, still, stow, walk, yawTo,
} from './kit';
import { SPOTS } from './spots';
import { DO } from './words';

// ---------------------------------------------------------------- the reef: a mask, and two thoughts

/**
 * Design 1.5, the parts that are said and handed over: the hut lends a mask (E at its box puts it
 * on her, pushed up on her forehead on land and down over her eyes in the water), the first time
 * she crosses the crest in a stretch she thinks "Not on the coral. It's alive.", and past the
 * buoys "The boats' channel is past the buoys." The swimming itself is the place's.
 */
export const reefThings: MomentBuilder = async (c) => {
  const sh = shared(c);
  const ground = groundOf(c);
  const me = c.place.actors[0];
  const worn = mask(sh.props);
  worn.visible = false;
  c.place.scene.add(worn);
  // The box of masks on the hut's deck is the place's (places/redsea/beach.ts): its lid 1.04 m up,
  // 0.4 m east of the plan's spot. She stands west of it, facing it.
  const boxAt = new Vector3(SPOTS.maskBox.x + 0.4, ground(SPOTS.maskBox.x, SPOTS.maskBox.z) + 1.04, SPOTS.maskBox.z);
  const stand = { x: boxAt.x - 0.7, z: boxAt.z, yaw: Math.PI / 2 };
  const head = new Matrix4();
  const q = new Quaternion();
  const up = new Vector3();
  const v = new Vector3();
  /** Swimming or floating: the body is carried by the water. */
  const inWater = (): boolean => !!me.person.seat?.carried;
  let crest = false;
  let channel = -99;
  let t = 0;
  // Looking under: with the mask on and afloat, E puts her face in the water and E again lifts it
  // (stopping lifts it too: the swim's own rule). The prompt is this moment's, so it shows while she swims.
  const swim = redseaWorld(c.place)?.swims?.swim ?? null;
  let stage: MomentStage | null = null;
  let look: 'under' | 'up' | null = null;
  let lookOff: (() => void) | null = null;
  const lookPrompt = (): void => {
    const want = stage && swim && sh.day.mask && inWater() && swim.floating < 0.5 ? (swim.under ? 'up' : 'under') : null;
    if (want === look) return;
    lookOff?.();
    lookOff = null;
    look = want;
    if (want && stage && swim) lookOff = stage.prompt({ id: `look-${want}`, prompt: want === 'under' ? DO.reef.under : DO.reef.up, at: () => me.person.position, reach: 4, run: () => { swim.lookUnder(want === 'under'); } });
  };

  return {
    id: 'do-reef', title: DO.reef.title, notice: DO.reef.notice, beats: ['sea-morning', 'sea-afternoon', 'sea-night'],
    at: () => me.person.position, radius: 1, leave: Infinity, repeat: true, actors: [], endings: {},
    run: async (s: MomentStage) => {
      stage = s;
      for (;;) {
        // The box: borrow or give back, whenever she is at it.
        const near = (): boolean => s.distance(boxAt) < 2.6;
        const crossing = (): boolean => !crest && me.person.position.x > SPOTS.crest.x0 && me.person.position.x < SPOTS.crest.x1 && me.person.position.z > SPOTS.crest.z0 && me.person.position.z < SPOTS.crest.z1 && ground(me.person.position.x, me.person.position.z) < 0;
        const past = (): boolean => me.person.position.x > SPOTS.buoys && t - channel > 60;
        await s.time.until(() => near() || crossing() || past(), 1e9);
        if (crossing()) { crest = true; await s.think(DO.reef.coral); continue; }
        if (past()) { channel = t; await s.think(DO.reef.channel); continue; }
        let go = false;
        const off = s.prompt({ id: 'mask', prompt: sh.day.mask ? DO.reef.maskBack : DO.reef.mask, at: boxAt, reach: 2.0, run: () => { go = true; } });
        await s.time.until(() => go || !near(), 1e9);
        off();
        if (!go) continue;
        await s.borrow(async (loan) => {
          if (!(await loan.walkTo(stand, boxAt))) return;
          // A hand into the box and up to the head.
          await me.hands.reach('R', () => new Matrix4().makeRotationX(-Math.PI / 2).setPosition(boxAt.x - 0.15, boxAt.y + 0.03, boxAt.z), new Vector3(0, 1, 0), 'wrap', { seconds: 0.6 }).catch(() => {});
          sh.day.mask = !sh.day.mask;
          await me.hands.letGo('R', new Vector3(0, 1, 0), 0.5).catch(() => {});
        });
      }
    },
    update: (dt) => {
      t += dt;
      lookPrompt();
      worn.visible = sh.day.mask && me.person.object.visible;
      if (!worn.visible) return;
      // On the face in the water; pushed up onto the forehead on land.
      me.person.head.updateWorldMatrix(true, false);
      head.copy(me.person.head.matrixWorld);
      me.person.headPosition(v);
      q.setFromRotationMatrix(head);
      // The head bone's own axes differ between bodies: the face is found from the body's facing.
      up.set(Math.sin(me.person.yaw), 0, Math.cos(me.person.yaw));
      const inside = inWater();
      worn.position.copy(v).addScaledVector(up, inside ? 0.02 : -0.02).add(new Vector3(0, inside ? -0.1 : 0.0, 0));
      worn.rotation.set(inside ? 0 : -0.5, me.person.yaw, 0);
      if (inside && me.person.seat?.tilt) worn.rotation.x = me.person.seat.tilt.pitch - Math.PI / 2;
    },
    reset: () => { crest = false; lookOff?.(); lookOff = null; look = null; stage = null; swim?.lookUnder(false); },
    dispose: () => release(c),
  };
};

// ---------------------------------------------------------------- sahlab and karkadeh

/**
 * Design 1.4. At the juice stand on the Mamsha, E at the counter takes a glass of sahlab or
 * karkadeh from the seller's hand; she drinks it standing, walking, or on a free plastic chair
 * along the wall. In the afternoon her cousin Salma does the same at the hut's bench and offers
 * her a glass of her own karkadeh.
 */
export const juiceStand: MomentBuilder = async (c) => {
  const sh = shared(c);
  const ground = groundOf(c);
  const seller = await person(c, 'hamdi', SPOTS.juiceMan);
  const salma = await person(c, 'volunteer', SPOTS.salma);
  giveRoom(c, [seller, salma]);
  const homes = new Homes(c.stage.camera);
  homes.add(seller, SPOTS.juiceMan, () => seller.home());
  const me = c.place.actors[0];
  const glasses = { sahlab: prop(c.place.scene, juiceGlass(sh.props, 'sahlab'), SPOTS.counter.x - 0.3, SPOTS.counter.y, SPOTS.counter.z), karkadeh: prop(c.place.scene, juiceGlass(sh.props, 'karkadeh'), SPOTS.counter.x + 0.3, SPOTS.counter.y, SPOTS.counter.z) };
  const salmaGlass = prop(c.place.scene, juiceGlass(sh.props, 'karkadeh', 'salma-glass'), SPOTS.salma.x, ground(SPOTS.salma.x, SPOTS.salma.z) + 0.47, SPOTS.salma.z - 0.45);
  // The plastic chairs along the wall are the place's (places/redsea/beach.ts, life.ts): she sits
  // on one with her glass as on any other. Salma's bench is the hut's.
  const seats = new SeatBook([seatAt('salma', SPOTS.salma.x, SPOTS.salma.z, SPOTS.salma.yaw, 'bench', ground)]);
  const salmaSit = (): void => { salma.person.seat = seats.pose('salma', ground, 'f_sit_chair_idle_relaxed_01'); };
  salmaSit();
  homes.add(salma, SPOTS.salma, () => { salma.home(); salmaSit(); });
  const gaze = new Gaze();
  const counterAt = new Vector3(SPOTS.counter.x, SPOTS.counter.y, SPOTS.counter.z);
  const hut = new Vector3(SPOTS.salma.x, 0, SPOTS.salma.z);
  let sipping = 0;
  let salmaSip = 3;
  let last: MomentStage | null = null;
  const holding = (): boolean => me.hands.item === glasses.sahlab || me.hands.item === glasses.karkadeh || me.hands.item === salmaGlass;

  /** Drink while walking or sitting: a sip every few seconds, four in all, then the glass goes back or into her bag. */
  const drink = async (s: MomentStage): Promise<void> => {
    for (let i = 0; i < 4 && holding(); i++) {
      await s.time.wait(i ? 5 : 2);
      if (!holding()) return;
      const it = me.hands.item!;
      await me.hands.moveTo(SIP, { seconds: 0.6 });
      await s.time.wait(1.0);
      if (me.hands.item === it) await me.hands.moveTo(GLASS_HELD, { seconds: 0.5 });
    }
  };

  const atCounter = async (s: MomentStage, kind: 'sahlab' | 'karkadeh'): Promise<void> => {
    const it = glasses[kind];
    // The seller lifts the glass off his side of the counter and holds it out; she takes it from his hand.
    await s.borrow(async (loan) => {
      if (!(await loan.walkTo(SPOTS.customer, counterAt))) return;
      await seller.hands.pickUp(it, { right: 0.05, up: -0.3, forward: 0.45, pitch: 0, yaw: Math.PI / 2 }).catch(() => {});
      if (seller.hands.item !== it) return;
      quiet(s.say(seller, 'Hamdi', DO.juice.seller));
      await me.hands.receive(seller.hands, 'R', GLASS_TAKE, GLASS_HELD).catch(() => {});
      if (me.hands.item === it) s.carry(it);
    });
  };

  return {
    id: 'do-juice', title: DO.juice.title, notice: DO.juice.notice, beats: ['sea-afternoon', 'sea-night'],
    at: () => (flat(me.person.position, hut) < flat(me.person.position, counterAt) ? hut : counterAt), radius: 6,
    // Walking off with a glass is part of it: the glass goes into her bag, not back by magic.
    get leave() { return holding() ? Infinity : 24; },
    repeat: true, actors: [seller, salma], endings: {},
    run: async (s) => {
      last = s;
      await homes.ready(s);
      for (;;) {
        if (holding()) {
          await drink(s);
          // Done, or walking off with it: back on the counter if near, else into her bag.
          // Finished: back on the counter when she passes it, into her bag once she is well away.
          const far = (): boolean => s.distance(counterAt) > 20 && s.distance(hut) > 20;
          await s.time.until(() => !holding() || s.distance(counterAt) < 3 || far(), 1e9);
          if (holding()) {
            const it = me.hands.item!;
            if (s.distance(counterAt) < 3) await s.borrow(async (loan) => { if (await loan.walkTo(SPOTS.customer, counterAt)) await me.hands.putDown(it.home.clone()); });
            else await stow(me, it);
          }
          if (!holding()) s.carry(null);
          continue;
        }
        let go: 'sahlab' | 'karkadeh' | 'salma' | null = null;
        const offs: (() => void)[] = [];
        if (s.distance(counterAt) < 6) {
          offs.push(s.prompt({ id: 'sahlab', prompt: DO.juice.sahlab, at: () => glasses.sahlab.position(new Vector3()), reach: 2.0, run: () => { go = 'sahlab'; } }));
          offs.push(s.prompt({ id: 'karkadeh', prompt: DO.juice.karkadeh, at: () => glasses.karkadeh.position(new Vector3()), reach: 2.0, run: () => { go = 'karkadeh'; } }));
        } else if (salma.person.object.visible && salma.hands.item === null) {
          gaze.set(salma, me);
          quiet(s.say(salma, 'Salma', DO.juice.salma));
          offs.push(s.prompt({ id: 'salma', prompt: DO.juice.salmaPrompt, at: () => salmaGlass.position(new Vector3()), reach: 2.4, run: () => { go = 'salma'; } }));
        }
        await s.time.until(() => go !== null || (s.distance(counterAt) > 7 && s.distance(hut) > 7), 1e9);
        for (const off of offs) off();
        gaze.clear();
        if (go === null) return null;
        if (go === 'salma') {
          await salma.hands.pickUp(salmaGlass, { right: 0.1, up: -0.35, forward: 0.4, pitch: 0, yaw: Math.PI / 2 }).catch(() => {});
          await s.borrow(async (loan) => {
            if (!(await loan.walkTo({ x: SPOTS.salma.x - 0.9, z: SPOTS.salma.z, yaw: Math.PI / 2 }, salmaGlass.position(new Vector3())))) return;
            await me.hands.receive(salma.hands, 'R', GLASS_TAKE, GLASS_HELD).catch(() => {});
            if (me.hands.item === salmaGlass) s.carry(salmaGlass);
          });
          if (salma.hands.item === salmaGlass) recall(salmaGlass, [salma.hands]);
        } else if (go) await atCounter(s, go);
        sipping = 0;
      }
    },
    update: (dt) => {
      homes.update();
      gaze.update();
      sipping += dt;
      // Salma sips her own and looks out at the water.
      salmaSip -= dt;
      if (salmaSip <= 0) { salmaSip = 9; if (salma.person.seat) salma.person.play(clip(salma, 'look'), { upperBody: true, fade: 0.6 }); }
    },
    reset: () => {
      if (last && holding()) last.carry(null);
      for (const g of [glasses.sahlab, glasses.karkadeh, salmaGlass]) { recall(g, [me.hands, seller.hands, salma.hands]); g.object.visible = true; }
      gaze.clear();
      still(seller);
      homes.later(seller);
      homes.later(salma);
    },
    dispose: () => release(c),
  };
};

// ---------------------------------------------------------------- the kite

/**
 * Design 1.4, "Fly the kite". Over the open sand when the wind is up, a child flies a kite. E
 * takes the spool from his hands; she can walk about with it (he walks along). Holding E lets
 * out line, and the kite climbs and goes further; walking across the wind leans it. At the
 * child, E gives it back.
 */
export const kite: MomentBuilder = async (c) => {
  const sh = shared(c);
  const ground = groundOf(c);
  const child = await person(c, 'child_a', SPOTS.kiteChild);
  giveRoom(c, [child]);
  const homes = new Homes(c.stage.camera);
  // Put back home empty-handed (someone().home resets the hands), he takes his spool again.
  homes.add(child, SPOTS.kiteChild, () => { child.home(); his(); });
  const along = new Alongside(c, child);
  const me = c.place.actors[0];
  const reel = prop(c.place.scene, spool(sh.props), SPOTS.kiteChild.x, -50, SPOTS.kiteChild.z);
  // A diamond of red and yellow with a ribbon tail.
  const sail = new BufferGeometry();
  sail.setAttribute('position', new Float32BufferAttribute([0, 0.55, 0, -0.38, 0.1, 0, 0, -0.55, 0, 0, 0.55, 0, 0, -0.55, 0, 0.38, 0.1, 0], 3));
  sail.setAttribute('color', new Float32BufferAttribute([0.85, 0.15, 0.1, 0.85, 0.15, 0.1, 0.85, 0.15, 0.1, 0.95, 0.75, 0.15, 0.95, 0.75, 0.15, 0.95, 0.75, 0.15], 3));
  sail.computeVertexNormals();
  const cloth = sh.own.add(new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.8 }));
  const body = new Mesh(sail, cloth);
  const tail = sh.props.solid([0, 1, 2, 3, 4].map((i) => sh.props.part(new BoxGeometry(0.08, 0.02, 0.18), i % 2 ? 0x2a6ad0 : 0xf2f2f2, 0, -0.62 - i * 0.22, 0, 0, i * 0.4)));
  body.add(tail);
  c.place.scene.add(body);
  const lineGeo = new BufferGeometry();
  lineGeo.setAttribute('position', new Float32BufferAttribute(new Float32Array(6), 3));
  const string = new Line(lineGeo, sh.own.add(new LineBasicMaterial({ color: 0xe8e8e8 })));
  string.frustumCulled = false;
  c.place.scene.add(string);
  const hand = new Vector3();
  const sky = new Vector3();
  const m = new Matrix4();
  let length = 18;
  let t = 0;
  let lean = 0;
  let last: MomentStage | null = null;
  const holder = (): typeof me => (me.hands.item === reel ? me : child);
  // His from the start, not only once the moment is met: the spool sits in his hand, and his
  // fingers close on it (contact) as soon as his story's time runs. Until then it follows his palm.
  const unGrip = new Matrix4().copy(reel.spec.main.matrix).invert();
  const palm = new Matrix4();
  const toPalm = (): void => {
    child.person.object.updateMatrixWorld(true);
    reel.setWorld(child.person.right.palmWorld(palm).multiply(unGrip));
  };
  const his = (): void => { if (!child.hands.item) void holdNow(child, reel, SPOOL_HELD).catch(() => {}); };
  his();
  const where = new Vector3(SPOTS.kite.x, 0, SPOTS.kite.z);

  return {
    id: 'do-kite', title: DO.kite.title, notice: DO.kite.notice, beats: ['sea-afternoon', 'sea-night'],
    at: () => (me.hands.item === reel ? me.person.position : where), radius: 7,
    get leave() { return me.hands.item === reel ? Infinity : 14; },
    repeat: true, actors: [child], endings: {},
    run: async (s) => {
      last = s;
      await homes.ready(s);
      if (child.hands.item !== reel) await holdNow(child, reel, SPOOL_HELD);
      for (;;) {
        if (me.hands.item !== reel) {
          let go = false;
          const off = s.prompt({ id: 'spool', prompt: DO.kite.take, at: () => reel.position(new Vector3()), reach: 2.6, run: () => { go = true; } });
          await s.time.until(() => go || s.distance(child.person.position) > 9, 1e9);
          off();
          if (!go) return null;
          await s.borrow(async (loan) => {
            // In front of him, a little to whichever side she comes from: never through him to his back.
            const c0 = child.person.position;
            const sides = [child.person.yaw - 0.8, child.person.yaw + 0.8].map((a) => ({ x: c0.x + Math.sin(a) * 0.8, z: c0.z + Math.cos(a) * 0.8 }));
            const near = flat(me.person.position, sides[0]) < flat(me.person.position, sides[1]) ? sides[0] : sides[1];
            if (!(await loan.walkTo({ ...near, yaw: yawTo(near, c0) }, reel.position(new Vector3())))) return;
            await me.hands.receive(child.hands, 'R', SPOOL_TAKE, SPOOL_HELD).catch(() => {});
            if (me.hands.item === reel) s.carry(reel);
          });
          if (me.hands.item !== reel) continue;
          along.start(1);
          quiet(s.think(DO.kite.out));
          sh.keys.flush();
        }
        // Hers until she gives it back at the child.
        let back = false;
        const off = s.prompt({ id: 'give', prompt: DO.kite.hand, at: () => child.person.headPosition(new Vector3()).setY(child.person.position.y + 1.0), reach: 2.6, run: () => { back = true; } });
        await s.time.until(() => back || me.hands.item !== reel, 1e9);
        off();
        if (back && me.hands.item === reel) {
          quiet(s.say(child, 'Aya', DO.kite.child));
          along.stop();
          // Up to her on the side he is already on, not round through her to her front.
          const toChild = yawTo(me.person.position, child.person.position);
          const by = { x: me.person.position.x + Math.sin(toChild) * 0.7, z: me.person.position.z + Math.cos(toChild) * 0.7 };
          await walk(c, child, { ...by, yaw: yawTo(by, me.person.position) }, 1.2);
          await child.hands.receive(me.hands, 'R', reel.spec.main, SPOOL_HELD).catch(() => {});
          s.carry(null);
          await walk(c, child, SPOTS.kiteChild, 1.2);
        }
      }
    },
    update: (dt) => {
      t += dt;
      homes.update();
      along.update(dt);
      // Line out while F is held (only while she has it), slowly back in otherwise, 12 to 40 m. Not E: the child walks
      // along beside her, so E is always "Let the child take it", and holding it gave the spool straight back.
      const mine = me.hands.held === reel;
      if (mine && sh.keys.held('KeyF')) length = Math.min(40, length + dt * 2.5);
      else length = Math.max(mine ? 12 : 18, length - dt * (mine ? 0.3 : 1));
      // Walking across the wind leans it; so do the arrow keys.
      const across = mine ? me.person.speed * Math.sin(me.person.yaw) : 0;
      const keysLean = mine ? (sh.keys.held('ArrowLeft') ? 1 : 0) - (sh.keys.held('ArrowRight') ? 1 : 0) : 0;
      lean += ((across * -0.35 + keysLean * 0.6) - lean) * Math.min(1, dt * 1.5);
      if (child.hands.item === reel && !child.hands.holding && me.hands.item !== reel) toPalm();
      const h = holder();
      if (reel.held || child.hands.item === reel) reel.position(hand); else child.person.headPosition(hand).setY(child.person.position.y + 1.1);
      void h;
      // The wind is from the north: the kite stands downwind, to the south, about fifty degrees up.
      const up = 0.9 + Math.sin(t * 0.7) * 0.05;
      const side = lean + Math.sin(t * 0.43) * 0.12;
      sky.set(hand.x + Math.sin(side) * Math.cos(up) * length, hand.y + Math.sin(up) * length, hand.z + Math.cos(side) * Math.cos(up) * length);
      body.position.copy(sky);
      m.lookAt(sky, hand, new Vector3(0, 1, 0));
      body.quaternion.setFromRotationMatrix(m);
      body.rotateZ(Math.sin(t * 1.9) * 0.25 + side * 0.5);
      tail.rotation.z = Math.sin(t * 3.1) * 0.3;
      const a = lineGeo.attributes.position as Float32BufferAttribute;
      a.setXYZ(0, hand.x, hand.y, hand.z);
      a.setXYZ(1, sky.x, sky.y, sky.z);
      a.needsUpdate = true;
      body.visible = string.visible = child.person.object.visible;
      void ground;
    },
    reset: () => {
      along.stop();
      if (last && me.hands.item === reel) last.carry(null);
      recall(reel, [me.hands, child.hands]);
      length = 18;
      still(child);
      homes.later(child);
      his();
    },
    dispose: () => release(c),
  };
};

// ---------------------------------------------------------------- football and pictures

/** Design 1.4, beach football on the pitch, afternoon and night: the shared ball, on sand. */
export const football: MomentBuilder = async (c) => ballActivity(c, {
  area: { x0: BLOCKS.pitch.x0, x1: BLOCKS.pitch.x1, z0: BLOCKS.pitch.z0, z1: BLOCKS.pitch.z1 },
  // The place's north goal (places/redsea/beach.ts): white posts 1.6 m either side, bar at 1.8, net 0.8 m behind.
  goal: { x: (BLOCKS.pitch.x0 + BLOCKS.pitch.x1) / 2, z: BLOCKS.pitch.z1, half: 1.6, depth: 0.8, bar: 1.8 },
  ponds: [], home: SPOTS.pitch, ground: groundOf(c),
  moment: { id: 'do-football', title: DO.football.title, notice: DO.football.notice, beats: ['sea-afternoon', 'sea-night'] },
});

/** Design 1.4, the camera at the mole light, the hull in the yard, the lookout, the mosque from the quay. */
export const pictures: MomentBuilder = async (c) => {
  const sh = shared(c);
  const m: Moment = cameraActivity(c, {
    spots: SPOTS.views, ground: groundOf(c), keys: sh.keys, keep: c.keep,
    moment: { id: 'do-camera', title: DO.picture.title, notice: DO.picture.notice, beats: ['sea-morning', 'sea-afternoon', 'sea-night'] },
  });
  const own = m.dispose;
  return { ...m, dispose: () => { own?.(); release(c); } };
};
