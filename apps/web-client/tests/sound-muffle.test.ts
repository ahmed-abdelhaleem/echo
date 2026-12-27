import { describe, expect, it } from 'vitest';
import { Mixer, UNDER_HZ } from '../src/audio/mixer';

/** Just enough of an audio context to build the mixer's graph and see how it is wired. */
function fakeContext(): { ctx: BaseAudioContext; edges: () => string[] } {
  const wires: [string, string][] = [];
  let n = 0;
  const param = (value: number) => {
    const p = { value, targets: [] as number[], setTargetAtTime(v: number) { p.targets.push(v); p.value = v; return p; }, setValueAtTime() { return p; }, linearRampToValueAtTime() { return p; }, cancelScheduledValues() { return p; } };
    return p;
  };
  const node = (kind: string): AudioNode => {
    const name = `${kind}${n++}`;
    const self: Record<string, unknown> = {
      name,
      gain: param(1), frequency: param(350), Q: param(1), threshold: param(0), knee: param(0), ratio: param(1), attack: param(0), release: param(0),
      type: 'lowpass',
      connect(to: { name: string }) { wires.push([name, to.name]); return to; },
      disconnect(to?: { name: string }) { for (let i = wires.length - 1; i >= 0; i--) if (wires[i][0] === name && (!to || wires[i][1] === to.name)) wires.splice(i, 1); },
    };
    return self as unknown as AudioNode;
  };
  const ctx = { currentTime: 0, createGain: () => node('gain'), createDynamicsCompressor: () => node('comp'), createBiquadFilter: () => node('filter') } as unknown as BaseAudioContext;
  return { ctx, edges: () => wires.map(([a, b]) => `${a}>${b}`) };
}

describe('muffle', () => {
  it('leaves the graph as it was until something muffles', () => {
    const { ctx, edges } = fakeContext();
    const m = new Mixer(ctx, { name: 'out' } as unknown as AudioNode);
    const before = edges();
    m.muffle(0);
    expect(edges()).toEqual(before);
    expect(before.some((e) => e.startsWith('filter'))).toBe(false);
  });

  it('puts one low-pass between the volume and the pause fade, closing as it goes under and opening again', () => {
    const { ctx, edges } = fakeContext();
    const m = new Mixer(ctx, { name: 'out' } as unknown as AudioNode);
    const volumeToFader = edges().find((e) => /^gain\d+>gain\d+$/.test(e) && edges().filter((x) => x.endsWith(`>${e.split('>')[0]}`)).length === 3)!;
    const [volume, fader] = volumeToFader.split('>');
    m.muffle(1);
    m.muffle(0.5);
    m.muffle(0);
    const now = edges();
    expect(now).not.toContain(`${volume}>${fader}`);
    const filters = now.filter((e) => e.startsWith('filter'));
    expect(filters).toHaveLength(1);
    const f = filters[0].split('>')[0];
    expect(now).toContain(`${volume}>${f}`);
    expect(now).toContain(`${f}>${fader}`);
    const freq = (m as unknown as { dull: { frequency: { targets: number[] } } }).dull.frequency.targets;
    expect(freq[0]).toBeCloseTo(UNDER_HZ, 3);
    expect(UNDER_HZ).toBe(600);
    expect(freq[1]).toBeGreaterThan(UNDER_HZ);
    expect(freq[1]).toBeLessThan(20000);
    expect(freq[2]).toBeCloseTo(20000, 3);
  });
});
