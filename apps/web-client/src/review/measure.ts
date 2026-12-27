/** Small pure measurements the recorder takes every frame. Kept apart so tests can check them. */

/** Degrees between the line from pelvis to neck and straight up. 0 is upright. */
export function leanDegrees(px: number, py: number, pz: number, nx: number, ny: number, nz: number): number {
  const dx = nx - px;
  const dy = ny - py;
  const dz = nz - pz;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return 0;
  return (Math.acos(Math.min(Math.max(dy / len, -1), 1)) * 180) / Math.PI;
}

/** A 5-second window of frame times, kept in a fixed buffer so it allocates nothing per frame. */
export class FrameWindow {
  private readonly ms: Float32Array;
  private n = 0;
  private sum = 0;
  private worst = 0;
  private cpu = 0;
  private calls = 0;
  private tris = 0;
  /** Where the worst frame happened, filled in by whoever calls add(). */
  worstAt: [number, number] = [0, 0];

  constructor(size = 1024) { this.ms = new Float32Array(size); }

  get count(): number { return this.n; }

  /** Returns true when this frame is the worst so far, so the caller can note where it was. */
  add(ms: number, cpuMs: number, calls: number, tris: number): boolean {
    if (this.n < this.ms.length) this.ms[this.n] = ms;
    this.n++;
    this.sum += ms;
    this.cpu += cpuMs;
    if (calls > this.calls) this.calls = calls;
    if (tris > this.tris) this.tris = tris;
    if (ms > this.worst) { this.worst = ms; return true; }
    return false;
  }

  /** Close the window: average, 95th percentile, worst, and the busiest frame's draw calls and triangles. */
  take(): { n: number; avg: number; p95: number; worst: number; cpu: number; calls: number; tris: number; at: [number, number] } | null {
    if (this.n === 0) return null;
    const kept = Math.min(this.n, this.ms.length);
    const sorted = Array.from(this.ms.subarray(0, kept)).sort((a, b) => a - b);
    const r = (x: number): number => Math.round(x * 100) / 100;
    const out = {
      n: this.n, avg: r(this.sum / this.n), p95: r(sorted[Math.min(kept - 1, Math.floor(kept * 0.95))]), worst: r(this.worst),
      cpu: r(this.cpu / this.n), calls: this.calls, tris: this.tris, at: [r(this.worstAt[0]), r(this.worstAt[1])] as [number, number],
    };
    this.n = 0; this.sum = 0; this.worst = 0; this.cpu = 0; this.calls = 0; this.tris = 0;
    return out;
  }
}

/** Shot labels end up in file names on disk, so they are reduced to a safe short word here and checked again by the server. */
export function shotLabel(kind: string): string {
  return kind.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'shot';
}
