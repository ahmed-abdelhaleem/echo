import type { PlaceId, StepSurface } from '../places/place';
import type { BeatId, Hour } from '../play/beats';
import { AMBIENCE } from './ambience';
import { Bicycle, type BicycleState } from './bicycle';
import { Guitar } from './busker';
import { footstep, oneShot, type Target } from './effects';
import { Engine, type EngineState } from './engine';
import type { Bed } from './outdoor';
import { Layer } from './layer';
import { music } from './music';
import { impulse, tail } from './reverb';
import { afterwards, type Census } from './voice';

export interface Point { x: number; y: number; z: number }

interface Room {
  place: PlaceId;
  input: GainNode;
  convolver: ConvolverNode;
  output: GainNode;
}

const FADE = 3;
/** The music bus, and how far the score steps back for someone really playing. */
const TUNE = 0.22;
const TUNE_UNDER_BUSKER = 0.03;
/** Places whose car is a diesel when the game does not say. */
const DIESEL_PLACES: readonly (PlaceId | null)[] = ['siwa'];
/** Where everything is cut off with the head under water. */
export const UNDER_HZ = 600;

/**
 * The whole sound graph on any audio context, live or offline:
 * voices -> buses (sfx, ambience, music) -> volume -> pause fade -> compressor -> limiter -> out.
 */
export class Mixer {
  readonly census: Census = { live: 0 };
  private readonly volume: GainNode;
  private readonly fader: GainNode;
  private readonly sfx: GainNode;
  private readonly amb: GainNode;
  private readonly tune: GainNode;
  private room: Room | null = null;
  private bed: Layer | null = null;
  private melody: Layer | null = null;
  /** The score's melody, apart from its pad, so it can thin out under water. */
  private lead: GainNode | null = null;
  place: PlaceId | null = null;
  hour: Hour = 'golden';
  /** The stretch being played, so a bed can tell two stretches of the same hour apart. */
  beat: BeatId | null = null;
  /** Put between the volume and the pause fade only once something muffles, so plain play is untouched. */
  private dull: BiquadFilterNode | null = null;
  /** What is heard only with the head under water, past the muffle: the reef, the snorkel. */
  private readonly deep: GainNode;
  private readonly deepVolume: GainNode;
  private muffled = 0;
  private heard = false;
  private bedControl: Bed | null = null;
  private motor: Engine | null = null;
  private bike: Bicycle | null = null;
  private guitar: Guitar | null = null;
  private readonly ear = { x: 0, y: 0, z: 0 };

  constructor(readonly ctx: BaseAudioContext, dest: AudioNode, readonly parts = { ambience: true, music: true }) {
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -2;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.08;
    const trim = ctx.createGain();
    trim.gain.value = 0.92;
    limiter.connect(trim).connect(dest);
    const glue = ctx.createDynamicsCompressor();
    glue.threshold.value = -16;
    glue.knee.value = 8;
    glue.ratio.value = 3;
    glue.attack.value = 0.004;
    glue.release.value = 0.25;
    glue.connect(limiter);
    this.fader = ctx.createGain();
    this.fader.connect(glue);
    this.volume = ctx.createGain();
    this.volume.connect(this.fader);
    this.sfx = ctx.createGain();
    this.amb = ctx.createGain();
    this.tune = ctx.createGain();
    this.sfx.gain.value = 2;
    this.amb.gain.value = 0.65;
    this.tune.gain.value = TUNE;
    for (const g of [this.sfx, this.amb, this.tune]) g.connect(this.volume);
    this.deepVolume = ctx.createGain();
    this.deepVolume.connect(this.fader);
    this.deep = ctx.createGain();
    this.deep.gain.value = 0;
    this.deep.connect(this.deepVolume);
  }

  setVolume(v: number): void {
    // Perceived loudness is roughly logarithmic; a square law makes the slider feel even.
    const g = Math.max(0, Math.min(1, v)) ** 2;
    this.volume.gain.setTargetAtTime(g, this.ctx.currentTime, 0.05);
    this.deepVolume.gain.setTargetAtTime(g, this.ctx.currentTime, 0.05);
  }

  fade(on: boolean, seconds: number): void {
    const g = this.fader.gain;
    const now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(on ? 1 : 0, now + seconds);
  }

  /**
   * Everything heard as if through water: 0 is clear, 1 is under the surface (low-passed at 600 Hz,
   * design 1.5). Eased, so going under and coming up are not clicks. What a bed sends to its layer's
   * `under` bus (the reef, the snorkel) comes up as the rest goes dull, and the score thins to its pad.
   */
  muffle(amount: number): void {
    const k = Math.max(0, Math.min(1, amount));
    const now = this.ctx.currentTime;
    if (Math.abs(k - this.muffled) > 1e-3) {
      this.deep.gain.setTargetAtTime(k, now, 0.12);
      this.lead?.gain.setTargetAtTime(1 - k, now, 0.4);
    }
    this.muffled = k;
    if (!this.dull) {
      if (k === 0) return;
      this.dull = this.ctx.createBiquadFilter();
      this.dull.type = 'lowpass';
      this.dull.Q.value = 0.5;
      this.dull.frequency.value = 20000;
      this.volume.disconnect(this.fader);
      this.volume.connect(this.dull).connect(this.fader);
    }
    // Logarithmic, so half way sounds half way: 20 kHz clear, 600 Hz under.
    this.dull.frequency.setTargetAtTime(20000 * (UNDER_HZ / 20000) ** k, now, 0.08);
  }

  /** Cross-fade to a place's ambience (for the hour of the evening), music and room, or to silence. */
  setPlace(place: PlaceId | null, hour: Hour = 'golden', beat: BeatId | null = null): void {
    if (place === this.place && hour === this.hour && beat === this.beat) return;
    const moved = place !== this.place;
    this.place = place;
    this.hour = hour;
    this.beat = beat;
    const now = this.ctx.currentTime;
    this.bed?.stop(now, FADE);
    this.bed = null;
    this.bedControl = null;
    if (!moved && place) {
      // Same place, later hour: only the ambience changes.
      this.startBed(place, this.room!.input, now);
      return;
    }
    this.melody?.stop(now, FADE * 1.5);
    this.melody = null;
    this.lead = null;
    for (const g of this.playing) g.cut();
    this.playing = [];
    this.guitar = null;
    this.tune.gain.setTargetAtTime(TUNE, now, 1);
    const old = this.room;
    if (old) {
      old.input.gain.setTargetAtTime(0, now + FADE * 0.5, FADE / 4);
      afterwards(this.ctx, old.output, now + FADE * 1.5 + 12 + tail(old.place), () => {
        for (const n of [old.input, old.convolver, old.output]) n.disconnect();
      });
    }
    this.room = null;
    if (!place) return;
    const room = this.makeRoom(place);
    this.room = room;
    if (this.parts.ambience) this.startBed(place, room.input, now);
    if (this.parts.music) {
      this.melody = new Layer(this.ctx, this.tune, room.input, now + 1, FADE * 2, this.census);
      this.lead = music(place, this.melody, hour, this.beat)?.lead ?? null;
      if (this.lead && this.muffled) this.lead.gain.value = 1 - this.muffled;
    }
  }

  private startBed(place: PlaceId, room: AudioNode, now: number): void {
    if (!this.parts.ambience) return;
    this.bed = new Layer(this.ctx, this.amb, room, now, FADE, this.census);
    this.bed.under = this.deep;
    this.bedControl = AMBIENCE[place](this.bed, this.hour, this.beat) ?? null;
    if (this.heard) this.bedControl?.listen?.(this.ear);
  }

  /**
   * Play extra bed parts on top of the place's own, through the ambience bus, the room and the
   * under-water bus as a bed would (labs and checks use it to hear one voice). Returns how to stop.
   */
  addBed(make: (l: Layer) => Bed | void, fade = 0.5): () => void {
    const l = new Layer(this.ctx, this.amb, this.room?.input ?? null, this.ctx.currentTime, fade, this.census);
    l.under = this.deep;
    const control = make(l) ?? null;
    const extra = { layer: l, control };
    this.extras.push(extra);
    if (this.heard) control?.listen?.(this.ear);
    return () => {
      l.stop(this.ctx.currentTime, fade);
      this.extras = this.extras.filter((e) => e !== extra);
    };
  }

  private extras: { layer: Layer; control: Bed | null }[] = [];

  /** The player's car: follow it every frame, or let it die away with null. */
  engine(state: EngineState | null, dt: number): void {
    if (!state) {
      this.motor?.stop();
      this.motor = null;
      return;
    }
    // The Siwa Toyota is the only car there and it is a diesel, until the game says so itself.
    if (!this.motor) this.motor = new Engine(this.ctx, this.sfx, undefined, { diesel: state.diesel ?? DIESEL_PLACES.includes(this.place!) });
    this.motor.set(state, dt);
  }

  /** The bicycle under the player: follow it every frame, or let it fall quiet with null. */
  bicycle(state: BicycleState | null): void {
    if (!state) {
      this.bike?.stop();
      this.bike = null;
      return;
    }
    if (!this.bike) this.bike = new Bicycle(this.ctx, this.sfx);
    this.bike.set(state);
  }

  /** A guitarist playing at a spot, or null for them to finish the tune. */
  busker(at: Point | null): void {
    if (!at) {
      this.guitar?.stop();
      this.guitar = null;
      this.tune.gain.setTargetAtTime(TUNE, this.ctx.currentTime, 3);
      return;
    }
    if (this.guitar && !this.guitar.done) { this.guitar.moveTo(at); return; }
    this.guitar = new Guitar(this.ctx, this.sfx, at);
    // The score steps aside while someone is really playing.
    this.tune.gain.setTargetAtTime(TUNE_UNDER_BUSKER, this.ctx.currentTime, 2);
    this.playing.push(this.guitar);
  }

  /** Guitars still sounding, including one that was asked to stop and is finishing its tune. */
  private playing: Guitar[] = [];

  private makeRoom(place: PlaceId): Room {
    const input = this.ctx.createGain();
    const convolver = this.ctx.createConvolver();
    convolver.normalize = false;
    convolver.buffer = impulse(this.ctx, place);
    const output = this.ctx.createGain();
    output.gain.value = place === 'street' ? 0.35 : 0.5;
    input.connect(convolver).connect(output).connect(this.volume);
    return { place, input, convolver, output };
  }

  /** Schedule ambience and music events up to `until` on the audio clock. */
  fill(until: number): void {
    this.bed?.fill(until);
    for (const e of this.extras) e.layer.fill(until);
    this.melody?.fill(until);
    for (const g of this.playing) g.fill(until);
    this.playing = this.playing.filter((g) => !g.done);
  }

  step(surface: StepSurface, speed: number, at: Point): void {
    footstep(surface, speed, this.target(at));
  }

  play(name: string, at?: Point): boolean {
    const target = this.target(at);
    const ok = oneShot(name, target);
    if (!ok) target.out.disconnect();
    return ok;
  }

  listen(at: Point, yaw: number): void {
    this.ear.x = at.x;
    this.ear.y = at.y;
    this.ear.z = at.z;
    this.bedControl?.listen?.(at);
    for (const e of this.extras) e.control?.listen?.(at);
    const l = this.ctx.listener;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    if (l.positionX) {
      const t = this.ctx.currentTime;
      // Glide between frames so camera motion never clicks, but jump on the first call or a cut.
      const cut = !this.heard || Math.hypot(l.positionX.value - at.x, l.positionZ.value - at.z) > 3;
      this.heard = true;
      const set = (p: AudioParam, v: number): void => {
        if (cut) p.setValueAtTime(v, t);
        else p.setTargetAtTime(v, t, 0.02);
      };
      set(l.positionX, at.x);
      set(l.positionY, at.y);
      set(l.positionZ, at.z);
      set(l.forwardX, fx);
      set(l.forwardY, 0);
      set(l.forwardZ, fz);
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
    } else {
      l.setPosition(at.x, at.y, at.z);
      l.setOrientation(fx, 0, fz, 0, 1, 0);
    }
  }

  /** Where a one-shot plays: through a panner at a point, or straight in if there is none. */
  private target(at?: Point): Target {
    const ctx = this.ctx;
    let out: AudioNode;
    if (at) {
      const p = ctx.createPanner();
      p.panningModel = 'equalpower';
      p.distanceModel = 'inverse';
      p.refDistance = 1.6;
      p.rolloffFactor = 0.9;
      p.maxDistance = 60;
      if (p.positionX) {
        p.positionX.value = at.x;
        p.positionY.value = at.y;
        p.positionZ.value = at.z;
      } else p.setPosition(at.x, at.y, at.z);
      p.connect(this.sfx);
      out = p;
    } else {
      out = ctx.createGain();
      out.connect(this.sfx);
    }
    // The panner (or plain gain) is handed to the voice so it is disconnected with it.
    return { ctx, out, own: out, room: this.room?.input ?? null, t: ctx.currentTime + 0.005, census: this.census };
  }
}
