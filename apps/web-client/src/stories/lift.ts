import { keepOutOfCrowd } from '../places/town-life';
import { nearestOnRoad, ROADS, SPOTS } from '../places/town-plan';
import type { MomentBuilder, MomentStage } from '../play/moment';
import type { RoadEvent } from '../play/vehicle';
import { silence, someone, whenFree } from './common';
import { Errand, flat, Gaze, giveWay, hideFar, Homes } from './props-kit';

/** Walter leans on the harbour railing, looking east to where the lighthouse is. */
const HOME = { x: 66, z: 58.3, yaw: Math.PI / 2 };
const LAMP = { x: SPOTS.lighthouse.x, z: SPOTS.lighthouse.z - 2.2, yaw: 0 };
const PARK = SPOTS.lighthouseCarPark;
/** On foot he goes along the promenade, then the coast road. */
const WAY = [{ x: 99, z: 58.2 }, { x: 122, z: 50.5 }, { x: 146, z: 59.5 }, { x: 170, z: 61.5 }, { x: PARK.x, z: PARK.z + 1 }, LAMP];
const COAST = ROADS.find((r) => r.id === 'coast')!;
/** Near enough for his knees: he walks to the car himself. Farther, the car is brought to him. */
export const WALK_TO_CAR = 32;
/** Pulled up this close, at a crawl, and he comes down to it. */
const PULLED_UP = 16;
/** How long he waits at the railing for the car, seconds. */
const WAITS = 300;

/** Lines for the ride, told one by one while the car is moving. */
const TALE = [
  'My father kept that lamp forty years. I just check it. Different job.',
  'There\'s a bulb the size of a cabbage in there. People never believe me.',
  'One winter it went out and six boats came home by the pub lights instead.',
  'Nobody was lost. The pub did very well that night.',
];

/**
 * The old fisherman on the promenade wants to get to the lighthouse to check the lamp.
 * He can be driven there (he gets in beside you and talks, minding how you drive),
 * walked part of the way with, or told no.
 */
const quietly = (p: Promise<void>): void => { p.catch(() => {}); };

export const lift: MomentBuilder = async (c) => {
  keepOutOfCrowd('fisher');
  const walter = await someone(c, 'fisher', HOME);
  const car = c.place.vehicles?.[0] ?? null;
  const gaze = new Gaze();
  const on = new Errand(walter);
  const camera = c.stage.camera.position;
  const me = c.place.actors[0];
  giveWay([walter], me);
  const homes = new Homes(c.stage.camera);
  homes.add(walter, HOME, () => { walter.home(); walter.person.object.visible = true; });
  /** Going to the car with the player, or riding in it: the story goes wherever they go. */
  let along = false;
  /** Waiting at the railing while the player fetches the car. */
  let waiting = false;
  /** What the drive has been like so far, filled in every frame while he rides. */
  const ride = { on: false, still: 0, fast: 0, coast: false, far: 0, best: Infinity, said: new Set<string>(), events: [] as RoadEvent[] };
  let walking = 0;

  const riding = (): boolean => !!car && car.passengers.includes(walter);
  /** Out of the car at once, without the door: only for resets. */
  const unseat = (): void => {
    if (car && car.passengers.includes(walter)) { if (car.drop) car.drop(walter); else car.passengers.splice(car.passengers.indexOf(walter), 1); }
    walter.person.seat = null;
    walter.person.lookTarget = null;
  };

  /**
   * He waits at the railing while the player goes for the car, a marker on him, and comes
   * down when it pulls up near. False when it never came.
   */
  const fetch = async (s: MomentStage, first: boolean): Promise<boolean> => {
    if (!car) return false;
    waiting = true;
    on.stop();
    gaze.set(walter, s.player);
    await s.say(walter, 'Walter', first ? 'Would you? I\'ll wait right here by the railing.' : 'I\'ll wait here, then.');
    gaze.clear();
    // Back to his railing if he had set off, and lean there.
    if (flat(walter.person.position, HOME) > 1) on.go(HOME, 0.9);
    s.mark(() => walter.person.position);
    let told = false;
    let away = 0;
    void s.time.run(WAITS, (_k, dt) => { away += dt; }).catch(() => {});
    try {
      const here = (): boolean => s.car === car && flat(car.position, walter.person.position) < PULLED_UP && Math.abs(car.speed) < 1.5;
      await s.time.until(() => {
        // Come back on foot without the car: he says once that he is still there.
        if (!told && !s.car && s.distance(walter.person.position) < 5 && away > 20) { told = true; quietly(s.say(walter, 'Walter', 'Still here. The car\'s the thing with wheels.')); }
        return here();
      }, WAITS);
      if (!here()) { quietly(s.say(walter, 'Walter', 'Ah well. The lamp will keep till morning.')); return false; }
      gaze.set(walter, s.player);
      await s.say(walter, 'Walter', 'There she is. Hold on, I\'ll come down.');
      return true;
    } finally {
      waiting = false;
      s.mark(null);
    }
  };

  /** Talk while driving: answers to the road first, the story in the gaps. */
  const talk = async (s: MomentStage): Promise<'arrived' | 'out'> => {
    let told = 0;
    let gap = 6;
    let asked = false;
    const line = (key: string, text: string): Promise<void> => { ride.said.add(key); return s.say(walter, 'Walter', text); };
    for (let t = 0; ; t += 0.25) {
      await s.time.wait(0.25);
      if (!s.car) return 'out';
      const there = flat(s.car.position, PARK) < 22;
      if (there && Math.abs(s.car.speed) < 0.5) return 'arrived';
      const e = ride.events.shift();
      if (e === 'horn' && !ride.said.has('horn')) { await line('horn', 'Ha! You tell them.'); continue; }
      if (e === 'bump' && !ride.said.has('bump')) { await line('bump', 'Whoops. The car\'s fine. So am I, mostly.'); continue; }
      if (e === 'ran-red' && !ride.said.has('red')) { await line('red', 'Was that one red? My eyes are worse than my knees.'); continue; }
      if (ride.fast > 3 && !ride.said.has('fast')) { await line('fast', 'Steady. That lighthouse has stood ninety years. It\'ll wait.'); continue; }
      if (ride.still > 7 && !there && !ride.said.has('still')) { await line('still', 'Take your time. I\'ve been late for things since 1971.'); continue; }
      if (ride.coast && !ride.said.has('coast')) { await line('coast', 'There, the coast road. Look at the water. My father fished all this.'); continue; }
      if (ride.far > 160 && !ride.said.has('long')) { await line('long', 'This is the long way round. I don\'t mind a long way round.'); continue; }
      if (t > gap && Math.abs(s.car.speed) > 1 && told < TALE.length) {
        await s.say(walter, 'Walter', TALE[told++]);
        gap = t + 11;
        if (told === 2 && !asked) {
          // A quiet choice in the talk; saying nothing is fine too.
          asked = true;
          const said = await s.offer([
            { id: 'boat', label: '"Do you still go out on the boat?"' },
            { id: 'lamp', label: '"Why does it matter, if nobody fishes at night now?"' },
          ], silence(s, s.car.position, 12, 1e9));
          if (said === 'boat') await s.say(walter, 'Walter', 'Not since my knees. I sit in it in the harbour, though. Counts.');
          else if (said === 'lamp') await s.say(walter, 'Walter', 'Somebody\'s always out. You just don\'t see them. That\'s the point.');
          else await s.say(walter, 'Walter', 'Quiet\'s good too. My wife liked a quiet drive.');
        }
      }
    }
  };

  return {
    id: 'lift', title: 'A lift to the lighthouse', notice: 'An old fisherman leans on the harbour railing, looking east toward the lighthouse.',
    beats: ['evening', 'late'], at: () => walter.person.position, radius: 10, actors: [walter],
    get leave() { return along || waiting || ride.on || walking ? Infinity : 30; },
    endings: {
      drove: { title: 'You drove Walter to the lighthouse', text: 'You gave Walter a lift out to the lighthouse and he told you about the lamp on the way.' },
      partway: { title: 'You drove Walter part of the way', text: 'You gave Walter a lift toward the lighthouse; he got out early and walked the rest.' },
      walked: { title: 'You walked with Walter', text: 'You walked along the harbour with Walter for a while, toward the lighthouse.' },
      declined: { title: 'You told Walter not tonight', text: 'You told Walter you couldn\'t take him. He said the lamp would keep till morning.' },
    },
    run: async (s) => {
      await homes.ready(s);
      const p = s.player;
      along = false;
      // On foot he speaks when someone is close; to a car pulled up on the road below the railing too.
      const close = (): boolean => s.distance(walter.person.position) < (s.car ? (Math.abs(s.car.speed) < 2 ? 14 : 0) : 7);
      if (!(await s.time.until(close, 120).then(close))) return null;
      // Never over somebody else: a phone call or another neighbour finishes first.
      if (!(await whenFree(s, () => walter.person.position, 16))) return null;
      gaze.set(walter, p);
      await s.say(walter, 'Walter', 'Evening. The lamp\'s playing up again. I can feel it from here.');
      await s.say(walter, 'Walter', 'You\'re not going out toward the lighthouse? My legs say no tonight.');
      // A car he can walk to, or one the player can go and fetch: either way the lift works.
      const near = !!car && (s.car === car || flat(car.position, walter.person.position) < WALK_TO_CAR);
      const said = await s.offer([
        ...(car ? [near ? { id: 'drive', label: '"I can drive you. The car\'s just here."' } : { id: 'fetch', label: '"I\'ll fetch the car and drive you."' }] : []),
        { id: 'walk', label: '"I\'ll walk with you a bit."' },
        { id: 'no', label: '"Sorry, not tonight."' },
      ], silence(s, walter.person.position, 18, 10));
      if (said === 'no') {
        await s.say(walter, 'Walter', 'No, no. It\'ll keep till morning. It always has.');
        gaze.clear();
        return 'declined';
      }
      if (said === null) {
        await s.say(walter, 'Walter', 'Never mind me. I talk to the sea mostly.').catch(() => {});
        gaze.clear();
        return null;
      }
      if (said === 'walk' || !car) {
        // Along the promenade together, at his pace, then he goes on alone.
        await s.say(walter, 'Walter', 'Lovely. Slowly, mind. These knees are older than the pier.');
        gaze.clear();
        walking = 1;
        on.go(WAY[0], 0.95);
        await s.time.until(() => flat(walter.person.position, WAY[0]) < 1.5 || s.distance(walter.person.position) > 25, 180);
        walking = 0;
        if (s.distance(walter.person.position) > 25) { on.go(LAMP, 0.9); return 'walked'; }
        gaze.set(walter, p);
        await s.say(walter, 'Walter', 'This\'ll do me. I\'ll take it from here. Go on, it\'s your evening.');
        gaze.clear();
        void (async () => { for (const w of WAY.slice(1)) { on.go(w, 0.9); await s.time.until(() => flat(walter.person.position, w) < 1.5, 200).catch(() => {}); } })();
        return 'walked';
      }
      along = true;
      let first = true;
      // Too far for his knees: he waits by the railing, marked, until the car pulls up.
      // Should the walk to the door still fall short, the car is brought nearer the same way.
      for (let tries = 0; ; tries++) {
        const reachable = (): boolean => flat(car.position, walter.person.position) < WALK_TO_CAR;
        if (!reachable()) {
          const fetched = await fetch(s, first);
          if (!fetched) {
            along = false;
            gaze.clear();
            on.go(HOME, 1);
            return null;
          }
        } else if (first) await s.say(walter, 'Walter', s.car === car ? 'You\'re very kind. Hold on, I\'ll come round.' : 'You\'re very kind. I\'ll follow you, slowly.');
        first = false;
        gaze.clear();
        // To the car, round to the passenger door, and in.
        on.go(car.door('passenger'), 1.05);
        await s.time.until(() => flat(walter.person.position, car.door('passenger')) < 0.5 && !walter.walker.busy, 45);
        on.stop();
        if (flat(walter.person.position, car.door('passenger')) <= 1.5) break;
        if (tries >= 2) { along = false; on.go(HOME, 1); await s.say(walter, 'Walter', 'Never mind. The lamp will keep till morning.'); return null; }
        gaze.set(walter, p);
        await s.say(walter, 'Walter', 'Could you bring it a little closer? My knees.');
      }
      await car.enter(walter, 'passenger');
      // The car is where the player goes next.
      s.mark(() => car.position);
      ride.on = true;
      Object.assign(ride, { still: 0, fast: 0, coast: false, far: 0, best: Infinity });
      ride.events.length = 0;
      ride.said.clear();
      // Sitting in the car he waits a while for the player, not for ever.
      await s.time.until(() => s.car === car, 40);
      s.mark(null);
      if (s.car !== car) {
        await s.say(walter, 'Walter', 'Changed your mind? That\'s all right.');
        await car.exit(walter);
        ride.on = false;
        along = false;
        on.go(HOME, 1);
        return null;
      }
      await s.say(walter, 'Walter', 'Right. Lighthouse. Along the coast road, if you don\'t mind. It\'s the pretty way.');
      const how = await talk(s);
      ride.on = false;
      if (how === 'arrived') await s.say(walter, 'Walter', 'Here we are. Thank you. I\'ll give the lamp a wave for you.');
      else await s.say(walter, 'Walter', 'I\'ll get out here, then. Good for the knees, a bit of a walk.');
      // He gets out when the car stands still.
      await s.time.until(() => Math.abs(car.speed) < 0.3, 60);
      if (!(await car.exit(walter))) { await s.time.wait(2); await car.exit(walter); }
      walter.walker.burden = 1;
      along = false;
      on.go(LAMP, 0.9);
      return how === 'arrived' ? 'drove' : 'partway';
    },
    update: (dt) => {
      homes.update();
      gaze.update();
      if (ride.on && car) {
        const s = Math.abs(car.speed);
        ride.still = s < 0.3 ? ride.still + dt : 0;
        ride.fast = s > 15 ? ride.fast + dt : Math.max(0, ride.fast - dt);
        if (car.position.x > 110 && nearestOnRoad(COAST, car.position.x, car.position.z).d < 5) ride.coast = true;
        const d = flat(car.position, PARK);
        ride.best = Math.min(ride.best, d);
        ride.far = Math.max(ride.far, d - ride.best);
      }
      // Walking together he keeps to the player's pace, a step behind and beside.
      if (walking && !walter.walker.busy) on.go(WAY[0], me.person.speed > 1.7 ? 1.3 : 0.95);
      on.update();
      if (!riding()) hideFar([walter], camera);
    },
    onRoad: (e) => { if (ride.on) ride.events.push(e); },
    reset: () => {
      const inside = riding();
      ride.on = false;
      walking = 0;
      along = false;
      waiting = false;
      on.stop();
      gaze.clear();
      unseat();
      // Out of a car he goes straight home; standing about, he walks back to the railing.
      if (inside) homes.now(walter); else homes.later(walter);
    },
  };
};

