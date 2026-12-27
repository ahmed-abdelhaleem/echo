import { Group, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3, type BufferGeometry, type Camera } from 'three';
import type { Actor, CrowdApi } from '../../places/place';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import { seatPose } from '../../open/seat-pose';
import { Gaze, quiet, type Part, type Props, type StoryContext } from '../shared/kit';
import { box, cyl, flat, groundOf, Homes, propsOf, dressedSomeone, winter, lend, hideUnseen } from './kit';
import { boatAt, boatRouteLength, DESIGN } from './spots';
import { storyState } from './state';
import { BOX, DO } from './words';

/*
 * The winter boat (design 3.2, 3.4): one small boat on the route between the ferry berth on
 * Skeppsbron and the north quay by the rink. The ride and sth-box share it, one per place.
 * It lies at one end or the other; nobody sees it cross unless they are aboard.
 */

const W = DO.boat;
const BEAM = 4.4;
const DECK = 0.9;
/** A true 3 m/s, 6 s still at the quay, 19 s under way, then a fade over the rest. */
const SPEED = 3;
const STILL = 6;
const UNDERWAY = 19;
const FADE = 1.1;

export interface Ferry {
  readonly boat: Group;
  /** Metres along the route from the berth. */
  s: number;
  /** Which way the bow points: +1 toward the north quay, -1 back. */
  dir: 1 | -1;
  readonly length: number;
  /** The deckhand on the quay by the gangway, rope in hand. */
  readonly deckhand: Actor;
  /** Someone is aboard and it is moving or about to. */
  busy: boolean;
  /** sth-box is going on at the berth: the deckhand is in it, and keeps his small talk to himself. */
  held: boolean;
  /** Where the gangway meets the quay at the end it lies at. */
  gangway(out?: Vector3): Vector3;
  /** Where on the quay a person waits to board, and faces the boat. */
  quay(): { x: number; z: number; yaw: number };
  /** The deck height under a point of the boat. */
  readonly deck: number;
  /** A seat on the deck bench as a world spot, facing out over the port side. */
  seat(out?: { x: number; y: number; z: number; yaw: number }): { x: number; y: number; z: number; yaw: number };
  place(): void;
}

const ferries = new WeakMap<object, Promise<Ferry>>();

/** The place's boat, made once. */
export function ferryOf(c: StoryContext): Promise<Ferry> {
  let f = ferries.get(c.place);
  if (!f) ferries.set(c.place, f = makeFerry(c));
  return f;
}

function hull(p: Props): Group {
  const g = new Group();
  const L = 16;
  const WHITE = 0xf1eee6;
  const RED = 0x6a1e1e;
  const TEAK = 0x7a5a3a;
  const parts: Part[] = [];
  const add = (geo: BufferGeometry, colour: number, x: number, y: number, z = 0): void => { parts.push(p.part(geo, colour, x, y, z)); };
  // The hull in slices, narrowing to the bow and a little to the stern: dark red at the water,
  // a black strake, white topsides, the planked deck.
  // The straight middle and the stern in slices; the bow is a round half-ellipse of its own below.
  const slices: [number, number, number][] = [[-7.7, -7, 0.82], [-7, 5, 1]];
  for (const [z0, z1, k] of slices) {
    const w = BEAM * k;
    const zc = (z0 + z1) / 2;
    const len = z1 - z0 + 0.01;
    add(box(w, 0.72, len), RED, 0, -0.04, zc);
    add(box(w + 0.07, 0.1, len), 0x161616, 0, 0.36, zc);
    add(box(w, 0.52, len), WHITE, 0, 0.64, zc);
    add(box(Math.max(0.2, w - 0.24), 0.05, len), 0x8a7a62, 0, DECK, zc);
    // Bulwarks: a low white wall each side, open on the port side amidships where the plank lies.
    for (const sx of [-1, 1]) {
      if (sx < 0 && z0 < 1.1 && z1 > -1.1) {
        if (z0 < -1.1) add(box(0.07, 0.34, -1.1 - z0), WHITE, sx * (w / 2 - 0.035), DECK + 0.17, (z0 - 1.1) / 2);
        if (z1 > 1.1) add(box(0.07, 0.34, z1 - 1.1), WHITE, sx * (w / 2 - 0.035), DECK + 0.17, (z1 + 1.1) / 2);
      } else add(box(0.07, 0.34, len), WHITE, sx * (w / 2 - 0.035), DECK + 0.17, zc);
    }
  }
  // The bow: round in plan, the same bands as the middle, from z 5 out to 8.2, a curved bulwark on it.
  const RZ = 3.2;
  const oval = (r: number, h: number): BufferGeometry => { const g = cyl(r, r, h, 28); g.scale(1, 1, RZ / (BEAM / 2)); return g; };
  add(oval(BEAM / 2 - 0.02, 0.72), RED, 0, -0.04, 5);
  add(oval(BEAM / 2 + 0.035, 0.1), 0x161616, 0, 0.36, 5);
  add(oval(BEAM / 2 - 0.01, 0.52), WHITE, 0, 0.64, 5);
  add(oval(BEAM / 2 - 0.12, 0.05), 0x8a7a62, 0, DECK, 5);
  for (let k = 0; k < 12; k++) {
    const a0 = (k / 12) * Math.PI;
    const a1 = ((k + 1) / 12) * Math.PI;
    const rx = BEAM / 2 - 0.035;
    const rz = RZ - 0.035;
    const x0 = Math.cos(a0) * rx;
    const z0 = 5 + Math.sin(a0) * rz;
    const x1 = Math.cos(a1) * rx;
    const z1 = 5 + Math.sin(a1) * rz;
    parts.push(p.part(box(0.07, 0.34, Math.hypot(x1 - x0, z1 - z0) + 0.02), WHITE, (x0 + x1) / 2, DECK + 0.17, (z0 + z1) / 2, 0, Math.atan2(x1 - x0, z1 - z0), 0));
  }
  add(box(BEAM * 0.82, 0.34, 0.07), WHITE, 0, DECK + 0.17, -7.7);
  // Rails on stanchions along both sides of the long deck, open at the plank.
  for (const sx of [-1, 1]) {
    const x = sx * (BEAM / 2 - 0.06);
    for (let z = -6.6; z <= 4.8; z += 1.42) {
      if (sx < 0 && Math.abs(z) < 1.2) continue;
      add(box(0.04, 0.72, 0.04), 0xe8e8e8, x, DECK + 0.68, z);
    }
    if (sx < 0) {
      add(box(0.05, 0.05, 5.6), 0xe8e8e8, x, DECK + 1.04, -3.9);
      add(box(0.05, 0.05, 3.8), 0xe8e8e8, x, DECK + 1.04, 3.0);
      add(box(0.03, 0.03, 5.6), 0xe8e8e8, x, DECK + 0.7, -3.9);
      add(box(0.03, 0.03, 3.8), 0xe8e8e8, x, DECK + 0.7, 3.0);
    } else {
      add(box(0.05, 0.05, 11.6), 0xe8e8e8, x, DECK + 1.04, -0.9);
      add(box(0.03, 0.03, 11.6), 0xe8e8e8, x, DECK + 0.7, -0.9);
    }
  }
  // The wheelhouse aft: white boards, a band of dark windows all round, a black roof under snow.
  const hz = -4.4;
  add(box(2.6, 2.0, 2.8), WHITE, 0, DECK + 1.0, hz);
  add(box(2.64, 0.62, 2.3), 0x24384a, 0, DECK + 1.45, hz);
  add(box(2.1, 0.62, 2.84), 0x24384a, 0, DECK + 1.45, hz);
  for (const k of [-0.7, 0, 0.7]) add(box(0.06, 0.66, 2.86), WHITE, k, DECK + 1.45, hz);
  for (const k of [-0.75, 0, 0.75]) add(box(2.66, 0.66, 0.06), WHITE, 0, DECK + 1.45, hz + k);
  add(box(2.9, 0.08, 3.1), 0x2a2a2a, 0, DECK + 2.04, hz);
  add(box(2.7, 0.07, 2.9), 0xf4f6f8, 0, DECK + 2.11, hz);
  add(box(0.7, 1.85, 0.05), 0x5a4228, 0.5, DECK + 0.95, hz + 1.42);
  // The funnel: black with the line's yellow band, and a mast with its lantern forward.
  add(cyl(0.3, 0.34, 1.5, 12), 0x1c1c1c, 0, DECK + 2.85, hz - 0.5);
  add(cyl(0.325, 0.345, 0.34, 12), 0xd9a830, 0, DECK + 2.95, hz - 0.5);
  add(cyl(0.035, 0.05, 3.4, 6), 0xe8e4dc, 0, DECK + 1.7, 5.6);
  add(box(0.9, 0.035, 0.035), 0xe8e4dc, 0, DECK + 2.9, 5.6);
  add(box(0.14, 0.18, 0.14), 0xffe2a8, 0, DECK + 3.45, 5.6);
  // Benches along both sides (she sits on the port one), slatted backs, and a locker on the foredeck.
  // (Only the port bench has a back: the camera looks at her across the starboard side.)
  add(box(0.42, 0.05, 4.2), TEAK, -(BEAM / 2 - 0.55), DECK + 0.45, 1.2);
  add(box(0.06, 0.45, 4.2), 0x5a4228, -(BEAM / 2 - 0.38), DECK + 0.68, 1.2);
  for (const k of [-1.9, 0, 1.9]) add(box(0.36, 0.42, 0.06), 0x3a2c1c, -(BEAM / 2 - 0.55), DECK + 0.22, 1.2 + k);
  add(box(0.42, 0.05, 3.0), TEAK, BEAM / 2 - 0.55, DECK + 0.45, -0.6);
  for (const k of [-1.3, 1.3]) add(box(0.36, 0.42, 0.06), 0x3a2c1c, BEAM / 2 - 0.55, DECK + 0.22, -0.6 + k);
  add(box(1.3, 0.5, 0.9), WHITE, 0, DECK + 0.26, 4.6);
  add(box(1.36, 0.05, 0.96), TEAK, 0, DECK + 0.53, 4.6);
  // Life rings on the wheelhouse, and snow lying on the foredeck and the locker.
  for (const sx of [-1, 1]) { add(box(0.07, 0.5, 0.5), 0xd8502a, sx * 1.33, DECK + 0.75, hz - 0.6); add(box(0.08, 0.26, 0.26), WHITE, sx * 1.33, DECK + 0.75, hz - 0.6); }
  add(box(BEAM * 0.5, 0.03, 1.5), 0xf4f6f8, 0, DECK + 0.04, 6.5);
  add(box(1.2, 0.03, 0.8), 0xf4f6f8, 0, DECK + 0.57, 4.6);
  g.add(p.solid(parts));
  void L;
  return g;
}

/** The gangplank: from the deck's side to the quay edge, along local -X. */
function plank(p: Props): Mesh {
  return p.solid([p.part(box(4.6, 0.06, 0.7), 0x8a7a62, -2.3, 0, 0), p.part(box(4.6, 0.05, 0.04), 0xd8d8d8, -2.3, 0.9, 0.33), p.part(box(4.6, 0.05, 0.04), 0xd8d8d8, -2.3, 0.9, -0.33)]);
}

/** How the boat lies at each end: its middle, its heading, and how far the plank reaches to the quay. */
const ENDS = [
  { ...boatAt(0), reach: 4.4 },
  // At the north quay it lies along the shore, port side to the quay.
  { x: DESIGN.boatNorth.x, z: -141 + BEAM / 2 + 0.3, yaw: Math.PI / 2, reach: 1.6 },
] as const;

const angle = (a: number, b: number, t: number): number => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
};

async function makeFerry(c: StoryContext): Promise<Ferry> {
  const p = propsOf(c);
  const ground = groundOf(c);
  const scene = c.place.scene;
  const length = boatRouteLength();
  const boat = hull(p);
  const board = plank(p);
  boat.add(board);
  scene.add(boat);
  const deckhand = await dressedSomeone(c, winter('fisher', ['puffer', 'beanie', 'mittens'], { puffer: 0xb8924a, beanie: 0x1d1f24, mittens: 0x2b2b2e }, { old: true }), { x: DESIGN.deckhand.x, z: DESIGN.deckhand.z, yaw: 0 });
  deckhand.person.ground = ground;
  /** Middle and heading at `s` going `dir`, eased into how it lies at either end. */
  const pose = (s: number, dir: number): { x: number; z: number; yaw: number } => {
    const r = boatAt(s);
    const out = { x: r.x, z: r.z, yaw: dir > 0 ? r.yaw : r.yaw + Math.PI };
    // The route starts where the boat lies at the berth; only the north quay needs easing into.
    for (const [i, e] of ENDS.entries()) {
      if (i === 0) continue;
      const near = length - s;
      const t = Math.max(0, 1 - near / 10);
      if (t <= 0) continue;
      const k = t * t * (3 - 2 * t);
      out.x += (e.x - out.x) * k;
      out.z += (e.z - out.z) * k;
      out.yaw = angle(out.yaw, e.yaw, k);
    }
    return out;
  };
  const end = (): (typeof ENDS)[number] => (f.s > length / 2 ? ENDS[1] : ENDS[0]);
  const f: Ferry = {
    boat, s: 0, dir: 1, length, deckhand, busy: false, held: false, deck: DECK,
    gangway: (out = new Vector3()) => {
      const e = end();
      // Port side: left of the heading.
      return out.set(e.x + Math.cos(e.yaw) * (BEAM / 2 + e.reach), 0, e.z - Math.sin(e.yaw) * (BEAM / 2 + e.reach));
    },
    quay: () => {
      const e = end();
      const g = f.gangway();
      const lx = Math.cos(e.yaw);
      const lz = -Math.sin(e.yaw);
      return { x: g.x + lx * 0.8, z: g.z + lz * 0.8, yaw: Math.atan2(-lx, -lz) };
    },
    seat: (out = { x: 0, y: 0, z: 0, yaw: 0 }) => {
      const st = pose(f.s, f.dir);
      const h = st.yaw;
      const lx = Math.cos(h);
      const lz = -Math.sin(h);
      out.x = st.x + lx * (BEAM / 2 - 0.6) + Math.sin(h) * 1.2;
      out.z = st.z + lz * (BEAM / 2 - 0.6) + Math.cos(h) * 1.2;
      out.y = DECK + 0.45;
      out.yaw = h + Math.PI / 2;
      return out;
    },
    place: () => {
      const st = pose(f.s, f.dir);
      boat.position.set(st.x, 0, st.z);
      boat.rotation.set(0, st.yaw, 0);
      // The plank is out only at a quay, on the port side, sloping up to the quay.
      const atEnd = f.s < 0.5 || f.s > length - 0.5;
      board.visible = atEnd && !f.busy;
      const e = end();
      const g = f.gangway();
      board.scale.set(e.reach / 4.4, 1, 1);
      // Local -X is the port side here (the plank is drawn along -X); it rises from the deck to the quay.
      board.position.set(-(BEAM / 2 - 0.1), DECK, 0);
      board.rotation.set(0, 0, -Math.atan2(ground(g.x, g.z) - DECK, e.reach));
      boat.updateMatrixWorld(true);
    },
  };
  f.place();
  return f;
}

/** A black veil just in front of the camera, for the one cut in the place: the boat's crossing. */
export class Veil {
  readonly mesh: Mesh;
  opacity = 0;
  constructor(private readonly camera: Camera) {
    const m = new MeshBasicMaterial({ color: 0x05070a, transparent: true, opacity: 0, depthTest: false, depthWrite: false });
    this.mesh = new Mesh(new PlaneGeometry(2, 2), m);
    this.mesh.renderOrder = 1e6;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }
  update(): void {
    const m = this.mesh.material as MeshBasicMaterial;
    m.opacity = this.opacity;
    this.mesh.visible = this.opacity > 0.001;
    if (!this.mesh.visible) return;
    this.camera.updateMatrixWorld();
    this.mesh.position.set(0, 0, -0.12).applyMatrix4(this.camera.matrixWorld);
    this.mesh.quaternion.setFromRotationMatrix(this.camera.matrixWorld);
  }
  dispose(): void { this.mesh.geometry.dispose(); (this.mesh.material as MeshBasicMaterial).dispose(); }
}

/**
 * do-boat. E boards and sits. For 6 s the boat is still at the quay and E (or walking off)
 * steps her back ashore; then 19 s under way at a true 3 m/s, and a short fade carries her the
 * rest to the far quay, where she steps ashore. 25 s in all; it cannot be left half-way.
 */
export const boatRide: MomentBuilder = async (c) => {
  const ferry = await ferryOf(c);
  const me = c.place.actors[0];
  const ground = groundOf(c);
  const scene = c.place.scene;
  // Where she steps ashore at either end, nobody of the crowd stands: she was put down inside a passer-by.
  const walkers = (c.place as { open?: { crowd: CrowdApi | null } }).open?.crowd ?? null;
  walkers?.keepClear('sth-boat-south', { x: DESIGN.ferry.x - 2.4, z: DESIGN.ferry.z, r: 1.6 });
  walkers?.keepClear('sth-boat-north', { x: DESIGN.northQuay.x, z: DESIGN.northQuay.z + 0.9, r: 1.6 });
  const veil = new Veil(c.stage.camera as Camera);
  scene.add(veil.mesh);
  const gaze = new Gaze();
  const homes = new Homes(c.stage.camera);
  const hand = ferry.deckhand;
  const seat = { x: 0, y: 0, z: 0, yaw: 0 };
  /** Where the deckhand stands at each end: by the gangway, on the quay. */
  const stand = (): { x: number; z: number; yaw: number } => {
    const q = ferry.quay();
    return { x: q.x + Math.cos(q.yaw) * 1.1, z: q.z - Math.sin(q.yaw) * 1.1, yaw: q.yaw };
  };
  /** His place is by the gangway at whichever end the boat lies: kept up to date when it changes ends. */
  const rehome = (): void => homes.add(hand, stand(), () => { const s = stand(); hand.person.place(s.x, s.z, s.yaw); });
  rehome();
  let aboard = false;
  let idle = 8;
  /** How many of his lines he has said to her this time on the quay. */
  let spoke = 0;
  let last: MomentStage | null = null;
  /** The player's own ground, kept while the deck is under her. */
  let own: ((x: number, z: number) => number) | null = null;

  /**
   * Aboard, the camera stands across the deck from her at the starboard rail and looks at her
   * on the port bench, the water going by behind: the quay's edge is higher than the deck, and
   * the usual camera behind her ends up in it, looking at snow.
   */
  const shot = { position: new Vector3(), target: new Vector3(), fov: 52 };
  const aim = (): void => {
    const bx = ferry.boat.position.x;
    const bz = ferry.boat.position.z;
    const dx = bx - seat.x;
    const dz = bz - seat.z;
    const d = Math.max(Math.hypot(dx, dz), 0.01);
    const fx = Math.sin(seat.yaw);
    const fz = Math.cos(seat.yaw);
    // Just past the middle of the deck and a little aft of her: near enough to see her face,
    // inside enough that what the boat passes close by does not come between.
    shot.position.set(bx + (dx / d) * 0.7 - fx * 1.0, DECK + 1.65, bz + (dz / d) * 0.7 - fz * 1.0);
    shot.target.set(seat.x + fx * 0.2, DECK + 0.95, seat.z + fz * 0.2);
  };
  let framed = false;
  const sit = (fade: number): void => {
    storyState(c.place).seated = true;
    ferry.seat(seat);
    me.person.place(seat.x, seat.z, seat.yaw);
    me.person.position.y = DECK;
    me.person.seat = seatPose({ x: seat.x, y: seat.y, z: seat.z, yaw: seat.yaw, kind: 'bench' }, 'f_sit_chair_idle_neutral_01', fade, () => DECK);
  };
  const ashore = (): void => {
    storyState(c.place).seated = false;
    const q = ferry.quay();
    me.person.seat = null;
    if (own) { me.person.ground = own; own = null; }
    me.person.place(q.x, q.z, q.yaw + Math.PI);
    aboard = false;
  };
  const fade = (s: MomentStage, to: number, seconds: number): Promise<void> => {
    const from = veil.opacity;
    return s.time.run(seconds, (k) => { veil.opacity = from + (to - from) * k; });
  };

  return {
    id: 'do-boat', title: W.title, notice: W.notice, beats: ['sth-day', 'sth-blue', 'sth-night'],
    at: () => ferry.gangway(new Vector3()).setY(ground(ferry.gangway().x, ferry.gangway().z)), radius: 5, repeat: true, actors: [hand], endings: {},
    get leave() { return aboard ? Infinity : 12; },
    run: async (s) => {
      last = s;
      await homes.ready(s);
      let go = false;
      const g = (): Vector3 => { const v = ferry.gangway(); return v.setY(ground(v.x, v.z) + 1); };
      let off = (): void => {};
      try {
        // The boat waits for the man with the second box (design 3.3.4): while that is going on at
        // the berth nobody is asked aboard, so it never casts off under his question.
        for (;;) {
          await s.time.until(() => !ferry.held || ferry.busy, 1e9);
          if (ferry.busy) return null;
          off = s.prompt({ id: 'board', prompt: W.board, at: g, reach: 2.4, run: () => { go = true; } });
          await s.time.until(() => go || ferry.busy || ferry.held, 1e9);
          off();
          if (go || ferry.busy) break;
        }
        if (!go || ferry.busy) return null;
        return await lend(c, s, async (loan) => {
          ferry.busy = true;
          // Across the plank: a short cut, as the eye does it.
          await fade(s, 1, 0.35);
          own = me.person.ground;
          me.person.ground = () => DECK;
          aboard = true;
          ferry.place();
          sit(0);
          aim();
          framed = true;
          loan.view(shot, 0.01);
          await fade(s, 0, 0.45);
          gaze.set(hand, me);
          if (s.quiet && !ferry.held) quiet(s.say(hand, BOX.deck, BOX.idle[1]));
          // Still at the quay: E or a push of the stick steps her back ashore.
          const k = await loan.keys([{ key: 'E', label: W.ashore }], STILL);
          if (k === 'E' || loan.left()) {
            await fade(s, 1, 0.3);
            framed = false;
            loan.view(null, 0.01);
            ashore();
            ferry.busy = false;
            ferry.place();
            await fade(s, 0, 0.4);
            return null;
          }
          gaze.set(hand, null);
          // Rope off, engine up, and away through the floes at a true 3 m/s.
          s.sound('splash', new Vector3(ferry.boat.position.x, 0, ferry.boat.position.z));
          quiet(s.think(W.underway));
          const from = ferry.s;
          const dir = ferry.dir;
          hand.person.object.visible = false;
          let t = 0;
          await s.time.run(UNDERWAY, (_k, dt) => {
            // Up to speed over the first three seconds, as an engine does.
            t += dt;
            ferry.s = Math.min(Math.max(ferry.s + dir * SPEED * Math.min(1, t / 3) * dt, 0), ferry.length);
            ferry.place();
            sit(0);
          });
          await fade(s, 1, FADE);
          ferry.s = from < ferry.length / 2 ? ferry.length : 0;
          ferry.place();
          sit(0);
          await s.time.wait(0.5);
          await fade(s, 0, FADE);
          quiet(s.think(ferry.s > 0 ? W.north : W.south));
          await s.time.wait(1.2);
          await fade(s, 1, 0.3);
          ferry.dir = ferry.s > 0 ? -1 : 1;
          ferry.busy = false;
          ferry.place();
          framed = false;
          loan.view(null, 0.01);
          ashore();
          rehome();
          homes.now(hand);
          hand.person.object.visible = true;
          await fade(s, 0, 0.4);
          return null;
        });
      } finally {
        off();
        last = null;
        framed = false;
        gaze.clear();
        if (aboard) {
          // Never left on a boat in the middle of the water.
          ferry.s = ferry.s > ferry.length / 2 ? ferry.length : 0;
          ferry.dir = ferry.s > 0 ? -1 : 1;
          ferry.busy = false;
          ferry.place();
          rehome();
          homes.now(hand);
          ashore();
        }
        veil.opacity = 0;
        ferry.busy = false;
        hand.person.object.visible = true;
      }
    },
    update: (dt) => {
      if (framed && aboard) aim();
      veil.update();
      homes.update();
      gaze.update();
      // The deckhand passes the time with whoever is on the quay.
      idle -= dt;
      // Each of his lines once while she is on the quay; gone and back, he may say them again.
      if (last && last.distance(hand.person.position) > 14) spoke = 0;
      if (idle <= 0 && last && !aboard && !ferry.held && last.quiet && spoke < BOX.idle.length && last.distance(hand.person.position) < 7) {
        idle = 14;
        quiet(last.say(hand, BOX.deck, BOX.idle[(Math.floor(hand.person.position.x * 7 + ferry.s) + spoke++) % BOX.idle.length]));
      }
      if (!aboard) hideUnseen(c.stage.camera, [hand]);
      // The boat lies where the player is not looking: when she is far from it and near the other end, it is there.
      if (!ferry.busy && !aboard) {
        const at = ferry.s > 0 ? DESIGN.northQuay : DESIGN.ferry;
        const other = ferry.s > 0 ? DESIGN.ferry : DESIGN.northQuay;
        if (flat(me.person.position, at) > 110 && flat(me.person.position, other) < 70 && !homes.sees(new Vector3(at.x, 1, at.z), 2)) {
          ferry.s = ferry.s > 0 ? 0 : ferry.length;
          ferry.dir = ferry.s > 0 ? -1 : 1;
          ferry.place();
          rehome();
          homes.now(hand);
        }
      }
    },
    reset: () => {
      gaze.clear();
      veil.opacity = 0;
      if (aboard) ashore();
      homes.later(hand);
    },
    dispose: () => veil.dispose(),
  };
};
