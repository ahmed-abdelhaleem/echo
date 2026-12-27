export class Cancelled extends Error {
  constructor() { super('cancelled'); }
}

interface Task { time: number; length: number; tick: (s: number, dt: number) => void; done: () => void; fail: (e: Error) => void }

/** Runs time-based steps from the game loop so sequences can be written as async code. */
export class Timeline {
  private tasks: Task[] = [];
  private closed = false;

  /** Call `tick` with progress 0..1 every frame, then resolve. */
  run(seconds: number, tick: (s: number, dt: number) => void = () => {}): Promise<void> {
    if (this.closed) return Promise.reject(new Cancelled());
    return new Promise((done, fail) => this.tasks.push({ time: 0, length: Math.max(seconds, 1e-4), tick, done, fail }));
  }

  wait(seconds: number): Promise<void> { return this.run(seconds); }

  /** Resolve once `test` is true, or after `limit` seconds. */
  async until(test: () => boolean, limit = 10): Promise<void> {
    let t = 0;
    while (t < limit && !test()) await this.run(1 / 30, (_s, dt) => { t += dt; });
  }

  update(dt: number): void {
    for (const t of [...this.tasks]) {
      t.time += dt;
      const s = Math.min(t.time / t.length, 1);
      t.tick(s, dt);
      if (s >= 1) {
        this.tasks = this.tasks.filter((x) => x !== t);
        t.done();
      }
    }
  }

  get idle(): boolean { return this.tasks.length === 0; }

  /**
   * Cancel, and refuse new steps until `open`. A step that finished in this very frame
   * wakes its sequence only afterwards; this ends that sequence at its next step.
   */
  close(): void { this.closed = true; this.cancel(); }
  open(): void { this.closed = false; }

  cancel(): void {
    const all = this.tasks;
    this.tasks = [];
    for (const t of all) t.fail(new Cancelled());
  }
}
