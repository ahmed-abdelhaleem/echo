import { CylinderGeometry, Group, Mesh, MeshStandardMaterial, BoxGeometry, Vector3 } from 'three';
import { DECK } from '../places/town-plan';
import type { Loan, Moment, MomentStage } from '../play/moment';
import type { StoryContext } from './common';
import { keys } from './do-keys';

/** The coin telescope at the end of the pier, looking out to sea. */
export const SCOPE = { x: -16.5, z: 95.1, yaw: 0 };
/** A coin buys this many seconds. */
export const SCOPE_SECONDS = 40;
/** How far it turns either way, and up and down, radians. */
export const SCOPE_TURN = 1.8;
export const SCOPE_TILT = { down: -0.22, up: 0.3 };

/** Move an aim, kept inside what the telescope's yoke allows. */
export function aimScope(aim: { yaw: number; pitch: number }, yaw: number, pitch: number): void {
  aim.yaw = Math.min(SCOPE_TURN, Math.max(-SCOPE_TURN, yaw));
  aim.pitch = Math.min(SCOPE_TILT.up, Math.max(SCOPE_TILT.down, pitch));
}

/** A dark ring round a bright circle, and a shutter that closes when the time is up. */
class Eyepiece {
  private root: HTMLDivElement | null = null;
  constructor(private readonly canvas: HTMLElement | null) {}
  show(on: boolean, closed = 0): void {
    if (!this.root && typeof document !== 'undefined') {
      const r = document.createElement('div');
      r.style.cssText = 'position:fixed;inset:0;pointer-events:none;opacity:0;transition:opacity .6s;';
      // Just above the picture and under the prompts, so "Step back" stays readable.
      if (this.canvas?.parentElement) this.canvas.after(r); else document.body.prepend(r);
      this.root = r;
    }
    if (!this.root) return;
    const open = Math.round(36 * (1 - closed));
    this.root.style.background = `radial-gradient(circle at 50% 50%, transparent 0, transparent ${open}vmin, #050607 ${open + 3}vmin)`;
    this.root.style.opacity = on ? '1' : '0';
  }
  /** Take the node out of the page again. */
  dispose(): void {
    this.root?.remove();
    this.root = null;
  }
}

/** Look through the pier telescope for a coin: turn it with the arrows; it closes after forty seconds. */
export function scope(c: StoryContext): Moment {
  const iron = new MeshStandardMaterial({ color: 0x2f5a4e, roughness: 0.45, metalness: 0.5 });
  const brass = new MeshStandardMaterial({ color: 0xb08d4a, roughness: 0.35, metalness: 0.8 });
  const stand = new Mesh(new CylinderGeometry(0.06, 0.1, 1.1, 10), iron);
  stand.position.set(SCOPE.x, DECK + 0.55, SCOPE.z);
  const head = new Group();
  head.position.set(SCOPE.x, DECK + 1.22, SCOPE.z);
  const box = new Mesh(new BoxGeometry(0.2, 0.2, 0.3), iron);
  const tube = new Mesh(new CylinderGeometry(0.055, 0.075, 0.42, 12), brass);
  tube.rotation.x = Math.PI / 2;
  tube.position.set(0, 0.03, 0.3);
  const eye = new Mesh(new CylinderGeometry(0.03, 0.03, 0.08, 8), iron);
  eye.rotation.x = Math.PI / 2;
  eye.position.set(0, 0.03, -0.18);
  head.add(box, tube, eye);
  for (const m of [stand, box, tube]) m.castShadow = true;
  c.place.scene.add(stand, head);
  c.place.world.post('telescope', SCOPE.x, SCOPE.z, 0.14, 1.4);
  const at = new Vector3(SCOPE.x, DECK + 1.25, SCOPE.z);
  const piece = new Eyepiece(c.stage?.renderer?.domElement ?? null);
  const aim = { yaw: 0, pitch: 0 };
  let using = false;

  const point = (): void => { head.rotation.set(-aim.pitch, SCOPE.yaw + aim.yaw, 0, 'YXZ'); };

  async function look(s: MomentStage, loan: Loan): Promise<void> {
    const p = s.player.person;
    if (!(await loan.walkTo({ x: SCOPE.x, z: SCOPE.z - 0.62, yaw: SCOPE.yaw }, at))) return;
    if (loan.left()) return;
    s.sound('coin', at);
    await s.time.wait(0.5);
    s.sound('drawer', at);
    aimScope(aim, 0, 0);
    using = true;
    // From the far end of the tube, so the telescope itself is never in the picture.
    const shot = { position: new Vector3(), target: new Vector3(), fov: 13 };
    const place = (): void => {
      const y = SCOPE.yaw + aim.yaw;
      shot.position.set(at.x + Math.sin(y) * 0.56, at.y + 0.03 + Math.sin(aim.pitch) * 0.5, at.z + Math.cos(y) * 0.56);
      shot.target.set(shot.position.x + Math.sin(y) * Math.cos(aim.pitch) * 50, shot.position.y + Math.sin(aim.pitch) * 50, shot.position.z + Math.cos(y) * Math.cos(aim.pitch) * 50);
    };
    place();
    loan.view(shot, 0.7);
    piece.show(true);
    p.lookTarget = shot.target;
    keys.flush();
    let left = SCOPE_SECONDS;
    let done = false;
    void (async () => { while (!done && !loan.left()) if ((await loan.keys([{ key: 'E', label: 'Step back' }], left)) === 'E') done = true; })().catch(() => {});
    try {
      while (!done && !loan.left() && left > 0) {
        await s.time.run(1 / 60, (_k, dt) => {
          left -= dt;
          const turn = (keys.held('ArrowLeft') ? 1 : 0) - (keys.held('ArrowRight') ? 1 : 0);
          const tilt = (keys.held('ArrowUp') ? 1 : 0) - (keys.held('ArrowDown') ? 1 : 0);
          aimScope(aim, aim.yaw + turn * dt * 0.5, aim.pitch + tilt * dt * 0.25);
          point();
          place();
          // The last few seconds the shutter starts to close.
          if (left < 2) piece.show(true, 1 - left / 2);
        });
      }
      if (left <= 0) s.sound('drawer', at);
    } finally {
      done = true;
      using = false;
      piece.show(false);
      p.lookTarget = null;
      loan.view(null, 0.8);
    }
  }

  return {
    id: 'do-scope', title: 'A telescope', notice: 'A coin telescope at the end of the pier.', beats: ['afternoon', 'evening', 'late'],
    at, radius: 6, leave: 12, repeat: true, actors: [], endings: {},
    update: (dt) => {
      // Left alone it drifts back to looking straight out.
      if (!using && (aim.yaw !== 0 || aim.pitch !== 0)) { const k = Math.exp(-0.5 * dt); aim.yaw *= k; aim.pitch *= k; point(); }
    },
    run: async (s) => {
      for (;;) {
        let go = false;
        const off = s.prompt({ id: 'scope', prompt: 'Look through the telescope', at, reach: 1.5, run: () => { go = true; } });
        await s.time.until(() => go || s.distance(at) > 8, 1e9);
        off();
        if (!go) return null;
        await s.borrow((loan) => look(s, loan));
      }
    },
    reset: () => { using = false; aimScope(aim, 0, 0); point(); },
    dispose: () => { piece.dispose(); },
  };
}
