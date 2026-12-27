import { noise } from './noise';
import { afterwards, clamp, rand, Voice } from './voice';

export interface EngineState {
  speed: number;
  throttle: number;
  /** A big four-cylinder diesel (the Siwa Toyota): lower, slower, with injector clatter. Read when the engine starts. */
  diesel?: boolean;
  /** Wheels spinning in sand, 0..1: a gritty hiss under the engine. */
  slip?: number;
  /** How hard the body is working over rough ground, 0..1; crossing 0.6 creaks the body once. */
  rough?: number;
}

/** Engine revs per minute for each metre per second of road speed, by gear. */
export const GEARS = [560, 330, 225, 170, 138];
const IDLE = 820;
const UP = 3300;
const DOWN = 1500;
/** The diesel: idles slower, changes up far earlier, and is out of breath by 4,200. */
export const DIESEL = { idle: 680, up: 2300, down: 1100, red: 4200 };

/**
 * Which gear a small car would be in, with some reluctance to change so it never hunts.
 * Pure, so it can be tested: give it the last gear and it returns the next.
 */
export function gearFor(speed: number, throttle: number, gear: number, diesel = false): number {
  const v = Math.abs(speed);
  let g = clamp(gear, 0, GEARS.length - 1);
  // Pressing on holds a gear longer; lifting off changes up early.
  const up = (diesel ? DIESEL.up : UP) * (0.75 + 0.35 * clamp(throttle, 0, 1));
  const down = diesel ? DIESEL.down : DOWN;
  while (g < GEARS.length - 1 && v * GEARS[g] > up) g++;
  while (g > 0 && v * GEARS[g] < down) g--;
  return speed < 0 ? 0 : g;
}

/** Engine speed in rpm for a road speed, gear and throttle; at a standstill the pedal revs it. */
export function rpmFor(speed: number, throttle: number, gear: number, diesel = false): number {
  const v = Math.abs(speed);
  const idle = diesel ? DIESEL.idle : IDLE;
  const rolling = v * GEARS[gear];
  const free = v < 1.5 ? idle + (diesel ? 1100 : 1800) * clamp(throttle, 0, 1) * (1 - v / 1.5) : 0;
  return clamp(Math.max(idle, rolling, free), idle, diesel ? DIESEL.red : 6200);
}

/**
 * A small four-cylinder petrol engine with tyres on tarmac and wind round the body.
 * One graph, built when the engine starts and steered every frame; nothing is allocated per frame.
 */
export class Engine {
  private readonly out: GainNode;
  private readonly nodes: AudioNode[] = [];
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly firing: OscillatorNode[] = [];
  private readonly body: BiquadFilterNode;
  private readonly growl: GainNode;
  private readonly intake: BiquadFilterNode;
  private readonly breath: GainNode;
  private readonly road: GainNode;
  private readonly tyres: GainNode;
  private readonly wind: GainNode;
  private gear = 0;
  private load = 0;
  private shift = 0;
  private stopped = false;
  private readonly diesel: boolean;
  /** Diesel only: injector clatter, its level and brightness. */
  private readonly knock: GainNode | null = null;
  private readonly knockTone: BiquadFilterNode | null = null;
  private readonly clatter: OscillatorNode | null = null;
  private readonly limp: OscillatorNode | null = null;
  private readonly sand: GainNode;
  private rough = 0;

  constructor(private readonly ctx: BaseAudioContext, private readonly dest: AudioNode, level = 0.025, o?: { diesel?: boolean }) {
    const t = ctx.currentTime;
    this.diesel = !!o?.diesel;
    this.out = this.gain(0, dest);
    this.out.gain.setValueAtTime(0, t);
    this.out.gain.linearRampToValueAtTime(level, t + 0.6);
    // The exhaust note: firing pulses (two a turn) with a half-order lope, through a dark filter.
    this.body = this.filter('lowpass', 400, 1.2, this.out);
    this.growl = this.gain(0.5, this.body);
    for (const [type, k, level] of [['sawtooth', 1, 1], ['square', 0.5, 0.35], ['sine', 2, 0.3]] as const) {
      const o = this.osc(type, 28 * k, this.gain(level, this.growl));
      this.firing.push(o);
    }
    // Induction roar and valve noise, which come up with load.
    this.breath = this.gain(0, this.out);
    this.intake = this.filter('bandpass', 300, 2, this.breath);
    this.loop('pink', this.intake);
    // Tyres and road: a low rumble and a broad hiss.
    this.road = this.gain(0, this.out);
    this.loop('brown', this.filter('lowpass', 320, 0.6, this.road));
    this.tyres = this.gain(0, this.out);
    this.loop('pink', this.filter('bandpass', 950, 0.7, this.tyres));
    this.wind = this.gain(0, this.out);
    this.loop('pink', this.filter('lowpass', 2600, 0.5, this.filter('highpass', 500, 0.6, this.wind)));
    // Sand thrown by spinning wheels: gritty and bright.
    this.sand = this.gain(0, this.out);
    this.loop('pink', this.filter('bandpass', 2200, 0.7, this.sand));
    this.loop('crackle', this.filter('highpass', 2500, 0.6, this.gain(0.8, this.sand)));
    if (this.diesel) {
      // The diesel's knock: a hard edge on every firing, heard as a rattle in the 1 to 3 kHz band,
      // through the engine block's own ring.
      this.knock = this.gain(0, this.out);
      this.knockTone = this.filter('bandpass', 1800, 1.6, this.knock);
      const sharp = this.filter('highpass', 900, 0.8, this.knockTone);
      this.clatter = this.osc('sawtooth', 22, sharp);
      // One cylinder knocks a little harder than the rest: a half-order lope in the clatter.
      this.limp = this.osc('sawtooth', 11, this.gain(0.45, sharp));
      // The body is heavier and darker.
      this.body.Q.value = 1.6;
    }
  }

  /** Follow the car; called every frame. */
  set(state: EngineState, dt: number): void {
    if (this.stopped) return;
    const t = this.ctx.currentTime;
    const throttle = clamp(state.throttle, -1, 1);
    const next = gearFor(state.speed, throttle, this.gear, this.diesel);
    // The clutch goes in for a moment at each change: load drops, revs fall to the new gear.
    if (next !== this.gear) this.shift = 0.28;
    this.gear = next;
    this.shift = Math.max(0, this.shift - dt);
    const pedal = this.shift > 0 ? 0 : Math.max(0, state.speed < 0 ? -throttle : throttle);
    this.load += (pedal - this.load) * Math.min(1, dt * 6);
    const rpm = rpmFor(state.speed, pedal, this.gear, this.diesel);
    const f = (rpm / 60) * 2;
    for (let i = 0; i < this.firing.length; i++) this.firing[i].frequency.setTargetAtTime(f * [1, 0.5, 2][i], t, 0.05);
    const v = Math.abs(state.speed);
    if (this.diesel) {
      this.body.frequency.setTargetAtTime(130 + f * 1.6 + 500 * this.load, t, 0.08);
      this.clatter!.frequency.setTargetAtTime(f, t, 0.05);
      this.limp!.frequency.setTargetAtTime(f / 2, t, 0.05);
      // Loudest at idle and light load, as a diesel is; it sinks under the roar when pulling.
      this.knock!.gain.setTargetAtTime(0.24 * (1 - 0.45 * this.load) * (rpm < 1800 ? 1 : 0.75), t, 0.1);
      this.knockTone!.frequency.setTargetAtTime(1500 + rpm * 0.3, t, 0.1);
    } else this.body.frequency.setTargetAtTime(180 + f * 2.2 + 900 * this.load, t, 0.06);
    this.sand.gain.setTargetAtTime(0.18 * clamp(state.slip ?? 0, 0, 1), t, 0.12);
    const rough = clamp(state.rough ?? 0, 0, 1);
    if (rough > 0.6 && this.rough <= 0.6) this.creak(t);
    this.rough = rough;
    this.growl.gain.setTargetAtTime(0.35 + 0.45 * this.load + rpm / 14000, t, 0.06);
    this.intake.frequency.setTargetAtTime(f * 4, t, 0.06);
    this.breath.gain.setTargetAtTime(0.02 + 0.12 * this.load * (rpm / 4000), t, 0.08);
    this.road.gain.setTargetAtTime(0.5 * clamp(v / 18, 0, 1.4), t, 0.15);
    this.tyres.gain.setTargetAtTime(0.25 * clamp(v / 22, 0, 1.4), t, 0.15);
    this.wind.gain.setTargetAtTime(0.35 * clamp(v / 30, 0, 1.3) ** 2, t, 0.2);
  }

  /** The body flexing over a crest: one groan of metal. */
  private creak(t: number): void {
    const v = new Voice(this.ctx, this.out, t, 1);
    const bp = v.filter('bandpass', rand(260, 420), 6);
    const shape = v.gain(0, bp);
    const len = rand(0.4, 0.7);
    shape.gain.setValueAtTime(0, t);
    shape.gain.linearRampToValueAtTime(0.5, t + len * 0.3);
    shape.gain.linearRampToValueAtTime(0, t + len);
    const o = v.osc('sawtooth', rand(18, 28), t, len, shape);
    for (let k = 1; k <= 6; k++) o.frequency.linearRampToValueAtTime(rand(12, 45), t + (len * k) / 6);
    v.done();
  }

  /** The key turned off: it dies away and everything is let go. A diesel's hot metal ticks on afterwards. */
  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    const t = this.ctx.currentTime;
    if (this.diesel) {
      const v = new Voice(this.ctx, this.dest, t, 0.02);
      let at = t + rand(0.8, 1.5);
      for (let i = 0; i < 12; i++) {
        const f = rand(2800, 5200);
        for (const [r, d] of [[1, 0.02], [1.7, 0.012]] as const) v.osc('sine', f * r, at, d + 0.02, v.hit(at, 0.001, rand(0.3, 1) / r, d));
        at += rand(0.4, 1.3) * (1 + i * 0.12);
      }
      v.done();
    }
    const g = this.out.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0, t + 0.5);
    for (const o of this.firing) o.frequency.setTargetAtTime(14, t, 0.15);
    for (const s of this.sources) s.stop(t + 0.6);
    afterwards(this.ctx, this.out, t + 0.7, () => { for (const n of this.nodes) n.disconnect(); });
  }

  get done(): boolean { return this.stopped; }

  private gain(level: number, to: AudioNode): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = level;
    g.connect(to);
    this.nodes.push(g);
    return g;
  }

  private filter(type: BiquadFilterType, freq: number, q: number, to: AudioNode): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    f.connect(to);
    this.nodes.push(f);
    return f;
  }

  private osc(type: OscillatorType, freq: number, to: AudioNode): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.connect(to);
    o.start();
    this.nodes.push(o);
    this.sources.push(o);
    return o;
  }

  private loop(kind: 'pink' | 'brown' | 'crackle', to: AudioNode): void {
    const s = this.ctx.createBufferSource();
    s.buffer = noise(this.ctx, kind);
    s.loop = true;
    s.connect(to);
    s.start(0, Math.random() * s.buffer.duration);
    this.nodes.push(s);
    this.sources.push(s);
  }
}
