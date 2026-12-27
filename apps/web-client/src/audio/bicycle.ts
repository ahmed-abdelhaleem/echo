import { noise } from './noise';
import { afterwards, clamp } from './voice';

export interface BicycleState {
  /** Metres per second along the road. */
  speed: number;
  /** The rider is turning the pedals; otherwise the hub freewheels and ticks. */
  pedalling: boolean;
}

/** Freewheel clicks per second at a road speed: the pawls go round with the wheel. */
export function tickRate(speed: number): number {
  return clamp(Math.abs(speed) * 5.5, 3, 34);
}

/** How loud the ticking is: only while coasting and rolling. */
export function tickLevel(state: BicycleState): number {
  const v = Math.abs(state.speed);
  return state.pedalling || v < 0.4 ? 0 : clamp(0.5 + v / 10, 0.5, 1);
}

const ticks = new WeakMap<BaseAudioContext, AudioBuffer>();

/** One freewheel click at the start of a short silent buffer; looping it with a moving loop end sets the rate. */
function tickBuffer(ctx: BaseAudioContext): AudioBuffer {
  let b = ticks.get(ctx);
  if (b) return b;
  const rate = ctx.sampleRate;
  b = ctx.createBuffer(1, Math.floor(rate * 0.4), rate);
  const d = b.getChannelData(0);
  const n = Math.floor(rate * 0.006);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const decay = Math.exp(-t / 0.0012);
    d[i] = decay * (0.6 * Math.sin(2 * Math.PI * 4300 * t) + 0.4 * Math.sin(2 * Math.PI * 7100 * t) + 0.25 * (Math.random() * 2 - 1));
  }
  ticks.set(ctx, b);
  return b;
}

/**
 * The bicycle: soft tyres rolling on the road, a little air at speed, and the freewheel ticking
 * while the rider coasts. One graph, built when they get on and steered every frame; nothing is
 * allocated per frame.
 */
export class Bicycle {
  private readonly out: GainNode;
  private readonly nodes: AudioNode[] = [];
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly tyres: GainNode;
  private readonly tread: BiquadFilterNode;
  private readonly air: GainNode;
  private readonly tick: GainNode;
  private readonly clicks: AudioBufferSourceNode;
  private stopped = false;

  constructor(private readonly ctx: BaseAudioContext, dest: AudioNode, level = 0.3) {
    const t = ctx.currentTime;
    this.out = this.gain(0, dest);
    this.out.gain.setValueAtTime(0, t);
    this.out.gain.linearRampToValueAtTime(level, t + 0.3);
    this.tyres = this.gain(0, this.out);
    this.tread = this.filter('bandpass', 500, 0.7, this.tyres);
    this.loop('pink', this.filter('lowpass', 2400, 0.5, this.tread));
    this.air = this.gain(0, this.out);
    this.loop('pink', this.filter('lowpass', 1800, 0.5, this.filter('highpass', 400, 0.6, this.air)));
    this.tick = this.gain(0, this.filter('highpass', 1800, 0.7, this.out));
    const s = ctx.createBufferSource();
    s.buffer = tickBuffer(ctx);
    s.loop = true;
    s.loopStart = 0;
    s.loopEnd = 1 / tickRate(0);
    s.connect(this.tick);
    s.start();
    this.nodes.push(s);
    this.sources.push(s);
    this.clicks = s;
  }

  /** Follow the bike; called every frame. */
  set(state: BicycleState): void {
    if (this.stopped) return;
    const t = this.ctx.currentTime;
    const v = Math.abs(state.speed);
    this.tyres.gain.setTargetAtTime(0.22 * clamp(v / 7, 0, 1.3), t, 0.12);
    this.tread.frequency.setTargetAtTime(380 + 110 * v, t, 0.15);
    this.air.gain.setTargetAtTime(0.12 * clamp(v / 10, 0, 1.2) ** 2, t, 0.2);
    this.tick.gain.setTargetAtTime(0.07 * tickLevel(state), t, 0.05);
    this.clicks.loopEnd = 1 / tickRate(v);
  }

  /** Off the bike: it all dies away and is let go. */
  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    const t = this.ctx.currentTime;
    const g = this.out.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0, t + 0.4);
    for (const s of this.sources) s.stop(t + 0.5);
    afterwards(this.ctx, this.out, t + 0.6, () => { for (const n of this.nodes) n.disconnect(); });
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

  private loop(kind: 'pink' | 'brown', to: AudioNode): void {
    const s = this.ctx.createBufferSource();
    s.buffer = noise(this.ctx, kind);
    s.loop = true;
    s.connect(to);
    s.start(0, Math.random() * s.buffer.duration);
    this.nodes.push(s);
    this.sources.push(s);
  }
}
