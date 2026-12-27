import { noise, type NoiseKind } from './noise';

/** Counts voices that are still connected, so tests can prove none leak. */
export interface Census { live: number }

export const rand = (a: number, b: number): number => a + Math.random() * (b - a);
export const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
export const chance = (p: number): boolean => Math.random() < p;
export const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
export const midi = (n: number): number => 440 * Math.pow(2, (n - 69) / 12);

/**
 * A short-lived group of nodes feeding one output. Every node made through it is
 * disconnected once the last scheduled sound has ended, so nothing leaks.
 */
export class Voice {
  readonly out: GainNode;
  private readonly nodes: AudioNode[] = [];
  private readonly sources: AudioScheduledSourceNode[] = [];
  private sentinel: ConstantSourceNode | null = null;
  private end: number;
  private finished = false;

  constructor(readonly ctx: BaseAudioContext, dest: AudioNode, readonly t: number, level = 1, private readonly census?: Census, send?: { to: AudioNode; level: number }) {
    this.out = this.track(ctx.createGain());
    this.out.gain.value = level;
    this.out.connect(dest);
    if (send && send.level > 0) {
      const s = this.gain(send.level, send.to);
      this.out.connect(s);
    }
    this.end = t;
    if (census) census.live++;
  }

  track<T extends AudioNode>(node: T): T {
    this.nodes.push(node);
    return node;
  }

  gain(level: number, to: AudioNode = this.out): GainNode {
    const g = this.track(this.ctx.createGain());
    g.gain.value = level;
    g.connect(to);
    return g;
  }

  filter(type: BiquadFilterType, freq: number, q = 0.7, to: AudioNode = this.out): BiquadFilterNode {
    const f = this.track(this.ctx.createBiquadFilter());
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    f.connect(to);
    return f;
  }

  pan(value: number, to: AudioNode = this.out): StereoPannerNode {
    const p = this.track(this.ctx.createStereoPanner());
    p.pan.value = clamp(value, -1, 1);
    p.connect(to);
    return p;
  }

  osc(type: OscillatorType, freq: number, t: number, seconds: number, to: AudioNode): OscillatorNode {
    const o = this.track(this.ctx.createOscillator());
    o.type = type;
    o.frequency.value = freq;
    o.connect(to);
    o.start(t);
    o.stop(t + seconds);
    this.sources.push(o);
    this.until(t + seconds);
    return o;
  }

  noise(kind: NoiseKind, t: number, seconds: number, to: AudioNode, rate = 1): AudioBufferSourceNode {
    const s = this.track(this.ctx.createBufferSource());
    s.buffer = noise(this.ctx, kind);
    s.loop = true;
    s.playbackRate.value = rate;
    s.connect(to);
    s.start(t, Math.random() * s.buffer.duration);
    s.stop(t + seconds);
    this.sources.push(s);
    this.until(t + seconds);
    return s;
  }

  /** A gain stage with a percussive envelope; returns the node to feed. */
  hit(t: number, attack: number, peak: number, decay: number, to: AudioNode = this.out): GainNode {
    const g = this.gain(0, to);
    env(g.gain, t, attack, peak, decay);
    this.until(t + attack + decay);
    return g;
  }

  /** When the last scheduled sound of this voice ends. */
  get ends(): number {
    return this.end;
  }

  until(t: number): void {
    this.end = Math.max(this.end, t);
  }

  /** End early: everything still sounding stops at `at` (used when its layer fades away). */
  cut(at: number): void {
    if (this.end <= at || !this.sentinel) return;
    this.end = at;
    for (const s of this.sources) s.stop(at);
    this.sentinel.stop(at + 0.05);
  }

  /** Schedule the clean-up; call once after everything is scheduled. */
  done(): void {
    if (this.finished) return;
    this.finished = true;
    this.sentinel = afterwards(this.ctx, this.out, this.end + 0.05, () => {
      for (const n of this.nodes) n.disconnect();
      if (this.census) this.census.live--;
    });
  }
}

/** Attack to a peak, then an exponential fall to silence over `decay` seconds. */
export function env(p: AudioParam, t: number, attack: number, peak: number, decay: number): void {
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + attack);
  p.setTargetAtTime(0, t + attack, decay / 5);
  p.setValueAtTime(0, t + attack + decay);
}

/**
 * Run `fn` when the audio clock passes `at`. Uses a silent source rather than a timer,
 * so it follows the audio clock through suspends and works offline. The source must be
 * connected into the live graph or some browsers never process it.
 */
export function afterwards(ctx: BaseAudioContext, into: AudioNode, at: number, fn: () => void): ConstantSourceNode {
  const s = ctx.createConstantSource();
  s.offset.value = 0;
  s.connect(into);
  s.onended = () => {
    s.disconnect();
    fn();
  };
  s.start(Math.max(ctx.currentTime, at - 0.01));
  s.stop(Math.max(ctx.currentTime, at));
  return s;
}
