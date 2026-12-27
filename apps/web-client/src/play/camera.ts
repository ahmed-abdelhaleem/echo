import { PerspectiveCamera, Vector3 } from 'three';
import { angleTo, clamp, damp, minJerk } from '../character/clips';
import type { Motion } from '../places/place';
import { seeThroughFocus, seeThroughPeople } from '../render/see-through';
import type { CollisionWorld } from '../world/collision';

export interface Framing { position: Vector3; target: Vector3; fov: number }

/**
 * How a way of getting about other than walking wants to be followed (swimming, skating).
 * Besides `Motion.camera`'s fields a motion's camera object may carry `yaw()`: the heading
 * the camera should look along (the rig's own `yaw` convention), or null to leave it to the
 * player. While the player is not turning the view the rig eases round to it, so a floating
 * body can be circled slowly. `Motion` lives in places/place.ts; this is read off the same
 * object, so a motion adds it with no change there.
 */
export type Suit = NonNullable<Motion['camera']>;
/** Seconds to ease into a suit and back out of it. */
const SUIT_EASE = 0.8;

const from = new Vector3();
const look = new Vector3();
const want = new Vector3();

/** What the rig follows while riding: a vehicle, read every frame. `ride()` is optional (see Vehicle.ride). */
interface Ride { position: Vector3; yaw: number; speed: number; kind?: string; ride?(): { sand: boolean; pitch: number } }

/** How the camera follows each kind of ride: further back and lower for a car, close for a bicycle. */
interface RideFeel { back: number; backPerSpeed: number; topSpeed: number; drop: number; pitch: number; fov: number; chase: number; swing: number; shoulder: number }
const CAR: RideFeel = { back: 5.9 - 2.7, backPerSpeed: 0.05, topSpeed: 16, drop: 0.12, pitch: 0.13, fov: 8, chase: 26, swing: 2.4, shoulder: 0 };
/** A rider sits high and the bicycle is short: a little extra room, a touch higher, a gently wider view at speed. */
/** From a car only big round things (the lighthouse, boulders) stop the camera; lamp posts and trunks flick past. */
const BIG_POST = 0.6;
/** Room kept round a trunk when sliding past it, and the most the camera's end slides sideways. */
const DODGE_MARGIN = 0.42;
const DODGE_MOST = 1.3;
/** Indoors the camera stays at least this high, tilting instead of sinking into the furniture. */
const INDOOR_FLOOR = 0.9;
/**
 * Over a place's own ground: how high the lens keeps, and over steps. Steps are told from a
 * slope by the ground's profile through the lens (six samples `probe` metres either way, along
 * x and along z): one rise of more than `step` that is `jump` times the mean rise is a step edge,
 * where a slope or a dune rises evenly.
 */
const LENS = { clear: 0.4, steps: 0.2, step: 0.06, probe: 0.25, jump: 2 };

/** Lowest the lens may be at (x, z) over a place's ground. */
function lensFloor(ground: (x: number, z: number) => number, x: number, z: number): number {
  const g = ground(x, z);
  if (!Number.isFinite(g)) return -Infinity;
  let stepped = false;
  for (const [ax, az] of [[1, 0], [0, 1]] as const) {
    let prev = NaN;
    let most = 0;
    let sum = 0;
    let n = 0;
    for (let i = 0; i <= 5; i++) {
      const t = -LENS.probe + (i * 2 * LENS.probe) / 5;
      const h = ground(x + ax * t, z + az * t);
      if (!Number.isFinite(h)) { prev = NaN; continue; }
      if (Number.isFinite(prev)) { const r = Math.abs(h - prev); most = Math.max(most, r); sum += r; n++; }
      prev = h;
    }
    if (n > 0 && most > LENS.step && most > (LENS.jump * sum) / n) stepped = true;
  }
  return g + (stepped ? LENS.steps : LENS.clear);
}
/**
 * On sand (design 2.5): lower and a little further back, so the slope of a face reads against
 * the horizon, which stays level; wider with speed, up to six degrees at the 11 m/s sand allows;
 * the pitch eases with the ground along the car instead of snapping to it.
 */
const SAND: RideFeel = { back: 5.9 - 2.7 + 0.5, backPerSpeed: 0.05, topSpeed: 11, drop: 0.42, pitch: 0.08, fov: 6, chase: 22, swing: 2.0, shoulder: 0 };
/** How much of the ground's slope along the car the sand camera's pitch takes, and its limits. */
const SAND_TILT = { share: 0.55, low: -0.14, high: 0.32, rate: 1.4 };
/**
 * Up a steep face on sand the camera used to stay where it follows on the flat: low, six metres
 * behind, the car a third of the picture and its roof above the middle of it, the face a wall of
 * sand with its crest out of sight or hidden behind the car. From `from` radians of climb, and
 * fully by `from + over`, it pulls back by `back` metres, looks `rise` metres higher and from
 * a little above that line instead of below it (`pitch`), past the car's roof: the car sits low
 * in the picture, all of it, and the crest it is driving at stays in. Eased at `rate` a
 * second, so cresting does not drop the view.
 */
const SAND_CLIMB = { from: 0.1, over: 0.35, back: 4.0, rise: 1.3, pitch: 0.1, rate: 1.2 };
/**
 * Tight places (a lane two metres wide, a court, a counter at her back, a pool's rim): where a
 * place opts in (`CameraRig.tight`, from `place.open.tight`) the camera, instead of being pushed
 * in to her head, comes up and looks over her shoulder. Each frame the boom is tried at her own
 * pitch and then ever steeper (`steps`, radians added, never past `top`); the first try that keeps
 * `enough` of the boom free of walls and of the ground is taken, else the one with most room.
 * It rises at `up` a second and comes back down at `down`, after `hold` seconds of the lower
 * way being free, so a doorway passed does not bob the view. The shoulder changes to the free
 * side at `side` a second. The sight line also keeps over the place's ground by up to `clear`
 * metres (`slope` of the distance from her head, from `from` metres out), which is what lifts
 * it over a rim, a kerb or a parapet the ground does not know, and going down a slope.
 */
const TIGHT = {
  steps: [0, 0.12, 0.25, 0.4, 0.55, 0.72, 0.9, 1.1, 1.3], top: 1.38, enough: 0.82, up: 7, down: 1.3, hold: 0.45, side: 3.5,
  clear: 0.7, slope: 1.1, from: 0.3, samples: 6,
  /** After an authored view the chase camera comes round behind her at this rate, and to this pitch. */
  home: 3.2, homePitch: 0.2,
};
/**
 * A picture higher than it is wide (a phone held upright). The field of view is measured up and
 * down, so at 390 x 844 the same 48 degrees left 23 across and her back filled half the width.
 * There the boom is `back` longer and the picture `wide` times taller in what it takes in (48
 * degrees become 68, 35 across): she is half the size, about the share of the picture she has
 * on a phone held sideways. It comes in evenly from a square picture to `aspect` and is nothing
 * at all in landscape. Authored shots are widened the same way and stand where they stood.
 */
export const TALL = { aspect: 0.46, back: 0.35, wide: 0.52 } as const;
const BIKE: RideFeel = { back: 0.75, backPerSpeed: 0.04, topSpeed: 9, drop: -0.08, pitch: 0.17, fov: 5, chase: 18, swing: 1.8, shoulder: 0.35 };

/** Third-person camera with collision, plus smooth hand-over to authored close framings. */
export class CameraRig {
  yaw = 0;
  pitch = 0.2;
  distance = 2.7;
  minDistance = 1.5;
  maxDistance = 3.6;
  height = 1.42;
  shoulder = 0.24;
  fov = 48;
  reduceMotion = false;
  readonly focus = new Vector3();
  /** Actual distance from the head after collision. */
  room = 2.7;
  /** How far people in the way are thinned out. */
  private clear = 0;
  private idleLook = 0;
  /** Sideways shift of the camera's end that keeps a trunk out of the line to the head. */
  private slide = 0;
  private readonly position = new Vector3();
  private readonly target = new Vector3();
  private frame: (() => Framing) | null = null;
  private blend = 0;
  private blendRate = 1.2;
  private readonly framed: Framing = { position: new Vector3(), target: new Vector3(), fov: 40 };
  /**
   * The place's own ground, given when a place is entered (the new open places), or null: then
   * the lens only keeps 18 cm over height 0, as Harbor always had it. With it the lens keeps
   * `LENS.clear` over the ground under it, so going down a slope or a slip face it never sinks
   * into the hill behind (and `LENS.steps` over steps, where the ground jumps).
   */
  ground: ((x: number, z: number) => number) | null = null;
  /**
   * The place opted in to the camera for tight places (see `TIGHT`): over the shoulder when
   * squeezed, the free shoulder, and behind her again after an authored view. False: exactly
   * the rig Harbor always had.
   */
  tight = false;
  /** Radians the boom is raised over the player's own pitch, and what it is easing to. */
  private lift = 0;
  private liftWant = 0;
  private liftHold = 0;
  /** Which shoulder, 1 right .. -1 left. */
  private sideK = 1;
  /** Coming round behind her after an authored view, until she looks about herself. */
  private homing = false;

  constructor(readonly camera: PerspectiveCamera, public world: CollisionWorld) {}

  snap(at: Vector3, yaw: number, pitch = 0.2): void {
    this.yaw = yaw;
    this.pitch = pitch;
    this.focus.copy(at);
    this.focus.y += this.height;
    this.room = this.distance;
    this.slide = 0;
    this.frame = null;
    this.blend = 0;
    this.lift = 0;
    this.liftWant = 0;
    this.liftHold = 0;
    this.sideK = 1;
    this.homing = false;
  }

  /**
   * How much of a boom of `reach` metres from (ox, oy, oz) along the pitch `pitch` is free: of
   * walls, and of the place's ground with the room a sight line wants over it.
   */
  private free(ox: number, oy: number, oz: number, pitch: number, reach: number, slide: number, sx: number, sz: number): number {
    const cp = Math.cos(pitch);
    let ux = -Math.sin(this.yaw) * cp * reach + sx * slide;
    let uz = -Math.cos(this.yaw) * cp * reach + sz * slide;
    let uy = Math.sin(pitch) * reach;
    const len = Math.hypot(ux, uy, uz);
    ux /= len; uy /= len; uz /= len;
    let room = this.world.castCamera(ox, oy, oz, ux, uy, uz, len, 0.14);
    const ground = this.ground;
    if (ground) {
      const flat = Math.hypot(ux, uz);
      for (let i = 1; i <= TIGHT.samples; i++) {
        const t = (len * i) / TIGHT.samples;
        if (t > room + len / TIGHT.samples) break;
        const g = ground(ox + ux * t, oz + uz * t);
        if (!Number.isFinite(g)) continue;
        const need = clamp((t * flat - TIGHT.from) * TIGHT.slope, 0, TIGHT.clear);
        if (oy + uy * t < g + need) { room = Math.min(room, (len * (i - 1)) / TIGHT.samples); break; }
      }
    }
    return room / len;
  }

  /** The lift a squeezed boom wants this frame: the least that frees it, else the one with most room. */
  private liftFor(ox: number, oy: number, oz: number, reach: number, slide: number, sx: number, sz: number): number {
    let best = 0;
    let most = -1;
    for (const add of TIGHT.steps) {
      const pitch = this.pitch + add;
      if (pitch > TIGHT.top && add > 0) break;
      const k = this.free(ox, oy, oz, pitch, reach, slide, sx, sz);
      if (k >= TIGHT.enough) return add;
      if (k > most + 0.04) { most = k; best = add; }
    }
    return best;
  }

  /** Move to an authored framing, or pass null to return to following. */
  setFraming(frame: (() => Framing) | null, seconds = 0.9): void {
    if (frame) {
      this.reframed = this.wantFrame && this.blend > 0.9 && frame !== this.frame;
      this.frame = frame;
      this.homing = false;
    } else if (this.wantFrame && this.tight) this.homing = true;
    this.wantFrame = frame !== null;
    this.blendRate = 1 / (this.reduceMotion ? 0.01 : seconds);
  }

  /** Follow a car from further back, or a bicycle a little closer, or null to follow the person again. */
  private carriage: Ride | null = null;
  /** How the current (or last) ride is followed; kept after getting off so the way back eases. */
  private feel: RideFeel = CAR;
  ride(car: Ride | null): void {
    if (car && !this.carriage) this.idleLook = 9;
    if (car) this.feel = car.kind === 'bike' ? BIKE : CAR;
    this.carriage = car;
  }
  private carBlend = 0;
  /** How far into the sand way of following, 0..1; exactly 0 wherever no ride asks for it. */
  private sandK = 0;
  /** How far into the climbing view, 0..1; exactly 0 off sand and on the flat. */
  private climb = 0;
  private readonly mixed: RideFeel = { ...CAR };

  /**
   * Follow differently while swimming or skating: `distance` back, focus `height` over the
   * body's feet, `lag` times the walking follow time, `fov`, and `roll()` radians banking the
   * view to the right (none with Reduce Motion). Left-out fields keep the rig's own; null eases
   * back to walking.
   */
  suit(c: Suit | null): void {
    if (c) this.suitLast = c;
    this.suitOn = c !== null;
  }
  private suitLast: Suit | null = null;
  private suitOn = false;
  private suitK = 0;

  /** The rig's distance, focus height, follow lag, field of view and roll, eased toward the suit. */
  private suited(dt: number): { distance: number; height: number; lag: number; fov: number; roll: number } {
    const c = this.suitLast;
    if (!c) return { distance: this.distance, height: this.height, lag: 1, fov: this.fov, roll: 0 };
    this.suitK = clamp(this.suitK + (this.suitOn ? dt : -dt) / SUIT_EASE, 0, 1);
    const k = minJerk(this.suitK);
    if (this.suitK === 0 && !this.suitOn) this.suitLast = null;
    const mix = (own: number, to: number | undefined): number => own + ((to ?? own) - own) * k;
    return {
      distance: mix(this.distance, c.distance), height: mix(this.height, c.height), lag: mix(1, c.lag), fov: mix(this.fov, c.fov),
      roll: this.reduceMotion ? 0 : (c.roll?.() ?? 0) * k,
    };
  }

  /** The ride's own feel mixed toward the sand one by `k`. */
  private sandFeel(from: RideFeel, k: number): RideFeel {
    const m = this.mixed;
    for (const key of Object.keys(SAND) as (keyof RideFeel)[]) m[key] = from[key] + (SAND[key] - from[key]) * k;
    return m;
  }

  private wantFrame = false;
  private reframed = false;
  get framing(): boolean { return this.wantFrame; }

  update(dt: number, subject: Vector3, lookX: number, lookY: number, zoom: number, heading: number, speed: number): void {
    const free = 1 - this.blend;
    const car = this.carriage;
    const ride = car?.ride?.() ?? null;
    this.sandK = damp(this.sandK, ride?.sand ? 1 : 0, 1.5, dt);
    if (this.sandK < 1e-4 && !ride?.sand) this.sandK = 0;
    const feel = this.sandK > 0 ? this.sandFeel(this.feel, this.sandK) : this.feel;
    this.climb = damp(this.climb, ride?.sand ? clamp((ride.pitch - SAND_CLIMB.from) / SAND_CLIMB.over, 0, 1) * this.sandK : 0, SAND_CLIMB.rate, dt);
    if (this.climb < 1e-4 && !(ride?.sand && ride.pitch > SAND_CLIMB.from)) this.climb = 0;
    const suit = this.suited(dt);
    this.carBlend = damp(this.carBlend, car ? 1 : 0, 3.2, dt);
    if (car) { subject = car.position; heading = car.yaw; speed = Math.abs(car.speed); }
    this.yaw -= lookX * free;
    this.pitch = clamp(this.pitch + lookY * free, -0.32, 0.95);
    this.distance = clamp(this.distance + zoom * 0.35, this.minDistance, this.maxDistance);
    this.idleLook = Math.abs(lookX) + Math.abs(lookY) > 1e-4 ? 0 : this.idleLook + dt;
    if (this.homing) {
      // Back from a hand-work view: round behind her, unless she takes the view herself or rides off.
      if (car || this.wantFrame || this.idleLook === 0 || !this.tight) this.homing = false;
      else {
        const off = angleTo(this.yaw, heading);
        const k = this.reduceMotion ? 1 : 1 - Math.exp(-TIGHT.home * dt);
        this.yaw += off * k;
        this.pitch += (TIGHT.homePitch - this.pitch) * k;
        if (Math.abs(off) < 0.01 && this.blend === 0) this.homing = false;
      }
    }
    const turn = !car && this.suitLast?.yaw ? this.suitLast.yaw() : null;
    if (turn !== null && this.idleLook > 0.6) {
      // A motion that wants the view round (circling a floating body): eased in with the suit
      // and after the player lets go of the view, so it never fights a hand on the stick.
      const k = minJerk(this.suitK) * clamp((this.idleLook - 0.6) / 0.8, 0, 1);
      this.yaw += angleTo(this.yaw, turn) * (1 - Math.exp(-(this.suitLast?.yawRate ?? 1.2) * k * dt));
    } else if (car ? speed > 1 && this.idleLook > 0.9 && car.speed > 0 : speed > 0.6 && this.idleLook > 1.4 && !this.reduceMotion) {
      // Drift behind the walker, but never when they are walking toward the lens.
      const off = angleTo(this.yaw, heading + Math.PI + Math.PI);
      if (car || Math.abs(off) < 2.2) this.yaw += off * (1 - Math.exp(-(car ? feel.swing : 0.75) * dt));
      // On sand the view tips with the face the car is on, eased, so a drop can be read.
      const tilt = car && this.sandK > 0 && ride && !this.reduceMotion ? this.sandK * clamp(-ride.pitch * SAND_TILT.share, SAND_TILT.low, SAND_TILT.high) : 0;
      this.pitch = damp(this.pitch, car ? feel.pitch + tilt + SAND_CLIMB.pitch * this.climb : 0.2, car && this.sandK > 0 ? 0.5 + SAND_TILT.rate * this.sandK : 0.5, dt);
    }
    want.set(subject.x, subject.y + suit.height - feel.drop * this.carBlend + SAND_CLIMB.rise * this.climb * this.carBlend, subject.z);
    const chase = (car ? feel.chase : 13) / suit.lag;
    this.focus.x = damp(this.focus.x, want.x, chase, dt);
    this.focus.y = damp(this.focus.y, want.y, 9 / suit.lag, dt);
    this.focus.z = damp(this.focus.z, want.z, chase, dt);

    // Offset over the right shoulder, less when a wall leaves no space for it.
    const sx = -Math.cos(this.yaw);
    const sz = Math.sin(this.yaw);
    const tight = this.tight && !car && this.carBlend < 0.02;
    const right = Math.max(0, this.world.castCamera(this.focus.x, this.focus.y, this.focus.z, sx, 0, sz, this.shoulder + 0.12, 0.1) - 0.12);
    let beside = right;
    if (tight) {
      // The free shoulder: the left one where a wall takes the right and leaves the left.
      const left = right < this.shoulder - 0.02 ? Math.max(0, this.world.castCamera(this.focus.x, this.focus.y, this.focus.z, -sx, 0, -sz, this.shoulder + 0.12, 0.1) - 0.12) : 0;
      const want = left > right + (this.sideK < 0 ? 0 : 0.06) ? -1 : 1;
      this.sideK = clamp(this.sideK + Math.sign(want - this.sideK) * Math.min(Math.abs(want - this.sideK), TIGHT.side * dt), -1, 1);
      beside = this.sideK >= 0 ? this.sideK * right : this.sideK * left;
    } else this.sideK = 1;
    // On an upright phone the picture is too narrow to stand beside anybody.
    const side = clamp((this.camera.aspect - 0.6) / 0.5, 0.15, 1) * beside * (1 - this.carBlend * (1 - feel.shoulder));
    // An upright phone: further back and wider (see TALL). Zero in any picture as wide as it is high.
    const tall = clamp((1 - this.camera.aspect) / (1 - TALL.aspect), 0, 1);
    const back = (suit.distance + feel.back * this.carBlend + (car ? Math.min(speed, feel.topSpeed) * feel.backPerSpeed : 0) + SAND_CLIMB.back * this.climb * this.carBlend) * (1 + TALL.back * tall);
    from.set(this.focus.x + sx * side, this.focus.y, this.focus.z + sz * side);
    if (tight) {
      // Squeezed: up and over the shoulder instead of in to her head; back down softly.
      const want = this.liftFor(from.x, from.y, from.z, back, this.slide, sx, sz);
      if (want >= this.liftWant) { this.liftWant = want; this.liftHold = 0; }
      else if ((this.liftHold += dt) > TIGHT.hold) this.liftWant = want;
      this.lift = damp(this.lift, this.liftWant, this.liftWant > this.lift ? TIGHT.up : TIGHT.down, dt);
      if (this.lift < 1e-4 && this.liftWant === 0) this.lift = 0;
    } else { this.lift = 0; this.liftWant = 0; this.liftHold = 0; }
    const pitch = this.lift > 0 ? Math.min(this.pitch + this.lift, Math.max(this.pitch, TIGHT.top)) : this.pitch;
    const cp = Math.cos(pitch);
    const dx = -Math.sin(this.yaw) * cp;
    const dy = Math.sin(pitch);
    const dz = -Math.cos(this.yaw) * cp;
    // On foot, slide round trunks and posts instead of jumping in to the head as one passes.
    const minPost = car ? BIG_POST : 0;
    const slideWant = car ? 0 : this.world.dodgePosts(from.x, from.y, from.z, dx, dy, dz, back, sx, sz, DODGE_MARGIN, minPost, this.slide, DODGE_MOST);
    this.slide = damp(this.slide, slideWant, 6, dt);
    let ux = dx * back + sx * this.slide;
    let uz = dz * back + sz * this.slide;
    let uy = dy * back;
    const reach = Math.hypot(ux, uy, uz);
    ux /= reach;
    uy /= reach;
    uz /= reach;
    const hit = this.world.castCamera(from.x, from.y, from.z, ux, uy, uz, reach, 0.14, minPost);
    // Walls cut the view at once; a trunk the slide has not cleared yet is closed in on gently.
    const wall = hit < reach - 1e-6 ? this.world.castCamera(from.x, from.y, from.z, ux, uy, uz, reach, 0.14, Infinity) : reach;
    const byPost = hit < wall - 0.05;
    const allowed = Math.max(hit, 0.35);
    // Pull in at once so walls never cut the view; ease back out.
    this.room = allowed < this.room ? damp(this.room, allowed, byPost ? 11 : 30, dt) : damp(this.room, allowed, 3.2, dt);
    if (this.room > wall + 0.05) this.room = wall + 0.05;
    // A trunk is closed in on gently, but never so late that the lens goes inside the bark
    // (blockers are 8 cm wider than the trunk drawn, and the ray keeps 14 cm off them).
    if (this.room > hit + (byPost ? 0.2 : 0.05)) this.room = hit + (byPost ? 0.2 : 0.05);
    // Indoors, looking up never puts the camera down among chair legs and under the counter.
    const floor = this.world.indoor ? INDOOR_FLOOR : 0.18;
    const lx = from.x + ux * this.room;
    const lz = from.z + uz * this.room;
    this.position.set(lx, Math.max(from.y + uy * this.room, Math.min(floor, from.y), this.ground ? lensFloor(this.ground, lx, lz) : -Infinity), lz);
    seeThroughFocus(this.focus.x, this.focus.y, this.focus.z);
    this.clear = damp(this.clear, this.wantFrame || this.room < 1.3 ? 0 : 1, 9, dt);
    seeThroughPeople(this.wantFrame || this.blend > 0 ? 0 : this.clear);
    this.target.copy(from);

    this.blend = clamp(this.blend + (this.wantFrame ? 1 : -1) * dt * this.blendRate, 0, 1);
    let fov = suit.fov + (this.reduceMotion ? 0 : feel.fov * this.carBlend * clamp(speed / feel.topSpeed, 0, 1));
    if (this.blend > 0 && this.frame) {
      const f = this.frame();
      // From one authored shot to a distant other one, cut like a film does; near ones glide.
      const cut = this.reframed && this.framed.position.distanceTo(f.position) > 1.2;
      this.reframed = false;
      if (cut || this.framed.fov === 0 || this.blend < 0.02) { this.framed.position.copy(f.position); this.framed.target.copy(f.target); }
      this.framed.position.lerp(f.position, 1 - Math.exp(-14 * dt));
      this.framed.target.lerp(f.target, 1 - Math.exp(-14 * dt));
      const k = minJerk(this.blend);
      this.position.lerp(this.framed.position, k);
      look.copy(this.target).lerp(this.framed.target, k);
      fov += (f.fov - fov) * k;
    } else {
      look.copy(this.target);
    }
    this.camera.position.copy(this.position);
    this.camera.lookAt(look);
    // Bank with a skater's lean; an authored framing stays level.
    if (Math.abs(suit.roll) > 1e-5) this.camera.rotateZ(-suit.roll * (1 - this.blend));
    if (tall > 0) fov = 2 * Math.atan(Math.tan((fov * Math.PI) / 360) * (1 + TALL.wide * tall)) * (180 / Math.PI);
    if (Math.abs(this.camera.fov - fov) > 0.01) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
  }
}
