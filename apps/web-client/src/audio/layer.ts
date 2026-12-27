import { noise, type NoiseKind } from './noise';
import { afterwards, rand, Voice, type Census } from './voice';

/** Something that happens again and again: `fire` schedules one event at t and returns the wait to the next. */
interface Stream {
  next: number;
  fire: (t: number) => number;
}

/**
 * A long-running group of sound: continuous loops plus streams of scheduled events.
 * Events are scheduled ahead in `fill`, never by timers, so the same code renders offline.
 */
export class Layer {
  readonly out: GainNode;
  private readonly nodes: AudioNode[] = [];
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly streams: Stream[] = [];
  private stopped = false;
  private voices: Voice[] = [];
  /**
   * Heard only with the head under water, and not muffled there: the reef's crackle, the snorkel.
   * The mixer sets it; null where nothing is ever under water (then such parts are silent).
   */
  under: AudioNode | null = null;

  constructor(readonly ctx: BaseAudioContext, dest: AudioNode, readonly room: AudioNode | null, readonly start: number, fade: number, readonly census?: Census) {
    this.out = this.track(ctx.createGain());
    this.out.gain.setValueAtTime(0, start);
    this.out.gain.linearRampToValueAtTime(1, start + fade);
    this.out.connect(dest);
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

  filter(type: BiquadFilterType, freq: number, q: number, to: AudioNode): BiquadFilterNode {
    const f = this.track(this.ctx.createBiquadFilter());
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    f.connect(to);
    return f;
  }

  /** A looping noise bed through a chain of filters ([type, Hz, Q]); returns its level control. `to` defaults to the layer's output. */
  loop(kind: NoiseKind, level: number, chain: [BiquadFilterType, number, number][], rate = 1, wet = 0, to: AudioNode = this.out): GainNode {
    const g = this.gain(level, to);
    if (wet > 0 && this.room) g.connect(this.gain(wet, this.room));
    let into: AudioNode = g;
    for (let i = chain.length - 1; i >= 0; i--) into = this.filter(chain[i][0], chain[i][1], chain[i][2], into);
    const s = this.track(this.ctx.createBufferSource());
    s.buffer = noise(this.ctx, kind);
    s.loop = true;
    s.playbackRate.value = rate;
    s.connect(into);
    s.start(this.start, Math.random() * s.buffer.duration);
    this.sources.push(s);
    return g;
  }

  /** A steady tone (hum, buzz). */
  tone(type: OscillatorType, freq: number, to: AudioNode): OscillatorNode {
    const o = this.track(this.ctx.createOscillator());
    o.type = type;
    o.frequency.value = freq;
    o.connect(to);
    o.start(this.start);
    this.sources.push(o);
    return o;
  }

  /** Sway a parameter around its own value with a steady oscillator: tremolo, pulsing, vibrato. */
  mod(p: AudioParam, depth: number, type: OscillatorType, freq: number): OscillatorNode {
    const g = this.track(this.ctx.createGain());
    g.gain.value = depth;
    g.connect(p);
    return this.tone(type, freq, g);
  }

  /** Let a parameter wander between lo and hi, changing roughly every `every` seconds. */
  drift(p: AudioParam, lo: number, hi: number, every: number): void {
    this.every(0, (t) => {
      p.setTargetAtTime(rand(lo, hi), t, every / 3);
      return every * rand(0.6, 1.4);
    });
  }

  every(first: number, fire: (t: number) => number): void {
    this.streams.push({ next: this.start + first, fire });
  }

  /** A voice for one event in this layer; `to` sends it through a bus of the layer's own, such as a placed source. */
  voice(t: number, level = 1, wet = 0, to: AudioNode = this.out): Voice {
    return new Voice(this.ctx, to, t, level, this.census, this.room ? { to: this.room, level: wet } : undefined);
  }

  /** Schedule everything due before `until`. */
  fill(until: number): void {
    if (this.stopped) return;
    const now = this.ctx.currentTime;
    this.voices = this.voices.filter((v) => v.ends > now);
    for (const s of this.streams) {
      // If the scheduler fell behind (a throttled tab), skip what was missed rather than play it in a burst.
      if (s.next < now) s.next = now + Math.random() * 0.3;
      // The guard scales with the span, so a long offline fill (a check rendering 40 s at once) is not cut short.
      const most = 200 + Math.ceil(Math.max(0, until - now) * 100);
      let guard = 0;
      while (s.next < until && guard++ < most) s.next += Math.max(0.01, s.fire(s.next));
    }
  }

  /** Hand a finished voice to the layer, which cuts it short if the layer stops first. */
  hold(v: Voice): void {
    v.done();
    this.voices.push(v);
  }

  stop(at: number, fade: number): void {
    if (this.stopped) return;
    this.stopped = true;
    const g = this.out.gain;
    g.cancelScheduledValues(at);
    g.setValueAtTime(g.value, at);
    g.linearRampToValueAtTime(0, at + fade);
    for (const s of this.sources) s.stop(at + fade + 0.05);
    for (const v of this.voices) v.cut(at + fade + 0.05);
    this.voices = [];
    afterwards(this.ctx, this.out, at + fade + 0.6, () => {
      for (const n of this.nodes) n.disconnect();
    });
  }
}
