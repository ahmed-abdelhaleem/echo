import { Matrix4, Quaternion, Vector3 } from 'three';
import { Item } from '../../play/item';
import type { Loan, Moment, MomentStage } from '../../play/moment';
import { showKeyHelp, type KeyHelp } from '../../ui/hints';
import { phone } from '../../world/models';
import type { Keys } from './keys';
import type { StoryContext } from './kit';

/** A place that asks for a picture: within `r` metres of it the phone can come out. */
export interface PictureSpot { id: string; x: number; z: number; r: number; yaw: number }

/** What one place's camera needs. All of it is the place's own: there are no defaults. */
export interface CameraOptions {
  spots: readonly PictureSpot[];
  /** Height of the place's ground, for where the prompt hangs. */
  ground(x: number, z: number): number;
  /** Raw keys for aiming and zooming: Harbor's, or a place's own from `rawKeys()`. */
  keys: Keys;
  /** Called with each picture taken, a small JPEG data URL: the journey's album keeps it. */
  keep(url: string): void;
  /**
   * How much nearer than it is the prompt counts (see `MomentStage.prompt`). Left out: -0.3 in
   * the open places, so a door, a seat or a counter in reach wins E and no "E to do what is
   * shown" hint is shown for the phone; Harbor's own default, as it always was.
   */
  bias?: number;
  /** How the moment is listed, and in which stretches it can be met. */
  moment: Pick<Moment, 'id' | 'title' | 'notice' | 'beats'>;
}

/** The bias of "Take a picture" wherever a place does not say its own. */
export const PHONE_BIAS = -0.3;

/** Keep the newest pictures, at most `size`. */
export function keep(list: string[], url: string, size: number): void {
  list.push(url);
  if (list.length > size) list.splice(0, list.length - size);
}

/** The spot the point is inside, the nearest if several. */
export function nearestSpot<S extends PictureSpot>(spots: readonly S[], x: number, z: number): S | null {
  let best: S | null = null;
  let d = Infinity;
  for (const v of spots) { const e = Math.hypot(v.x - x, v.z - z); if (e < v.r && e < d) { d = e; best = v; } }
  return best;
}

/**
 * Thin corner marks and a thirds grid over the picture while framing; a white blink for the
 * shutter. It owns its three nodes in the page: made on first use, removed by `dispose()`.
 */
export class Finder {
  private root: HTMLDivElement | null = null;
  private flash: HTMLDivElement | null = null;
  private thumb: HTMLImageElement | null = null;
  private gone = false;
  private build(): void {
    if (this.root || this.gone || typeof document === 'undefined') return;
    const r = document.createElement('div');
    r.style.cssText = 'position:fixed;inset:6% 9%;pointer-events:none;opacity:0;transition:opacity .5s;z-index:5;'
      + 'background:linear-gradient(#fff3,#fff3) 33.3% 0/1px 100% no-repeat,linear-gradient(#fff3,#fff3) 66.6% 0/1px 100% no-repeat,'
      + 'linear-gradient(#fff3,#fff3) 0 33.3%/100% 1px no-repeat,linear-gradient(#fff3,#fff3) 0 66.6%/100% 1px no-repeat;';
    for (const [t, l] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
      const c = document.createElement('div');
      c.style.cssText = `position:absolute;width:28px;height:28px;${t ? 'bottom' : 'top'}:0;${l ? 'right' : 'left'}:0;border:0 solid #fffc;border-${t ? 'bottom' : 'top'}-width:2px;border-${l ? 'right' : 'left'}-width:2px;`;
      r.appendChild(c);
    }
    const f = document.createElement('div');
    f.style.cssText = 'position:fixed;inset:0;background:#fff;opacity:0;pointer-events:none;transition:opacity .35s;z-index:6;';
    const t = document.createElement('img');
    t.style.cssText = 'position:fixed;right:3%;bottom:6%;width:15%;border:5px solid #15181c;border-radius:10px;box-shadow:0 6px 24px #0007;opacity:0;transform:rotate(-3deg);transition:opacity .6s;pointer-events:none;z-index:6;';
    document.body.append(r, f, t);
    this.root = r; this.flash = f; this.thumb = t;
  }
  show(on: boolean): void { this.build(); if (this.root) this.root.style.opacity = on ? '1' : '0'; }
  /** Take the three nodes out of the page again. Safe to call twice, and before anything was shown. */
  dispose(): void {
    this.root?.remove();
    this.flash?.remove();
    this.thumb?.remove();
    this.root = this.flash = this.thumb = null;
    this.gone = true;
  }
  blink(url: string): void {
    this.build();
    const { flash, thumb } = this;
    if (!flash || !thumb) return;
    flash.style.transition = 'none';
    flash.style.opacity = '0.7';
    requestAnimationFrame(() => { flash.style.transition = 'opacity .35s'; flash.style.opacity = '0'; });
    thumb.src = url;
    thumb.style.opacity = '1';
    setTimeout(() => { thumb.style.opacity = '0'; }, 2600);
  }
}

// Scratch for one call at a time: nothing is remembered in them.
const UP = new Vector3(0, 1, 0);
/** The keys for framing, in the hint line while the phone is up. */
export const CAMERA_HELP: KeyHelp = {
  keys: ['← → ↑ ↓', 'aim, 1 and 2 zoom. Moving puts it away too.'],
  touch: ['', 'Walk to put it away.'],
  pad: ['', 'Move to put it away.'],
};
const v1 = new Vector3();
const q1 = new Quaternion();

/**
 * The player's phone camera at the places that ask for it: frame, zoom, take a picture, keep
 * it. The moment's `dispose` takes the viewfinder's nodes out of the page.
 */
export function cameraActivity(c: StoryContext, o: CameraOptions): Moment {
  const VIEWS = o.spots;
  if (!VIEWS.length) throw new Error('cameraActivity needs at least one spot');
  const { keys, ground: groundAt } = o;
  // Always at hand: it must not win E from what stands in reach, nor ask for a hint.
  const bias = o.bias ?? (c.place.id === 'town' ? undefined : PHONE_BIAS);
  const nearestView = (x: number, z: number): PictureSpot | null => nearestSpot(VIEWS, x, z);
  const spec = phone();
  spec.object.visible = false;
  c.place.scene.add(spec.object);
  const item = new Item(spec);
  const finder = new Finder();
  const where = new Vector3();
  const ahead = new Vector3();
  const player = (): Vector3 => c.place.actors[0].person.position;
  let view: PictureSpot | null = null;
  /** The picture place nearest the player, even from afar, so the moment is met only there. */
  let near: PictureSpot = VIEWS[0];
  const at = (): Vector3 => where.set(near.x, 0, near.z);

  /** The right hip pocket, where the phone lives. */
  const pocket = (s: MomentStage, out: Matrix4): Matrix4 => {
    const p = s.player.person;
    const sin = Math.sin(p.yaw);
    const cos = Math.cos(p.yaw);
    v1.set(p.position.x - cos * 0.19 + sin * 0.03, p.position.y + 0.93, p.position.z + sin * 0.19 + cos * 0.03);
    q1.setFromAxisAngle(UP, p.yaw - Math.PI / 2);
    return out.compose(v1, q1, new Vector3(1, 1, 1));
  };

  const capture = (): string | null => {
    const canvas = c.stage.renderer.domElement;
    // The frame we are about to draw over is gone after compositing: draw it now and copy at once.
    c.stage.render(0);
    const w = 320;
    const h = 200;
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const g = out.getContext('2d');
    if (!g) return null;
    const sw = canvas.width * 0.82;
    const sh = Math.min(canvas.height * 0.88, (sw * h) / w);
    g.drawImage(canvas, (canvas.width - sw) / 2, (canvas.height - sh) / 2, sw, sh, 0, 0, w, h);
    return out.toDataURL('image/jpeg', 0.72);
  };

  async function frame(s: MomentStage, loan: Loan): Promise<void> {
    const p = s.player;
    const rest = new Matrix4();
    item.setWorld(pocket(s, rest));
    item.captureRest();
    spec.object.visible = true;
    let out = false;
    try {
      await p.hands.pickUp(item, { right: 0.06, up: 0.3, forward: 0.36, pitch: 0.05 });
      if (p.hands.item !== item) return;
      out = true;
      const yaw0 = p.person.yaw;
      let yaw = yaw0;
      let pitch = 0.04;
      let zoom = 1;
      const shot = { position: new Vector3(), target: new Vector3(), fov: 50 };
      const place = (): void => {
        // Just in front of the phone, looking where it looks.
        item.position(shot.position);
        shot.position.x += Math.sin(yaw) * 0.04;
        shot.position.z += Math.cos(yaw) * 0.04;
        shot.target.set(shot.position.x + Math.sin(yaw) * Math.cos(pitch) * 10, shot.position.y + Math.sin(pitch) * 10, shot.position.z + Math.cos(yaw) * Math.cos(pitch) * 10);
        shot.fov = 52 / zoom;
      };
      place();
      loan.view(shot, 0.9);
      finder.show(true);
      keys.flush();
      showKeyHelp(CAMERA_HELP);
      let done = false;
      void (async () => { while (out && !done && !loan.left()) if ((await loan.keys([{ key: 'E', label: 'Take the picture' }, { key: 'F', label: 'Put it away' }], 60)) === 'F') done = true; })().catch(() => {});
      while (!done && !loan.left()) {
        await s.time.run(1 / 60, (_k, dt) => {
          const turn = (keys.held('ArrowLeft') ? 1 : 0) - (keys.held('ArrowRight') ? 1 : 0);
          const tilt = (keys.held('ArrowUp') ? 1 : 0) - (keys.held('ArrowDown') ? 1 : 0);
          yaw += turn * dt * 0.7 / zoom;
          pitch = Math.min(0.6, Math.max(-0.45, pitch + tilt * dt * 0.5 / zoom));
          const z = (keys.held('Digit2') ? 1 : 0) - (keys.held('Digit1') ? 1 : 0);
          zoom = Math.min(4, Math.max(1, zoom * Math.exp(z * dt * 1.6 - keys.wheel() * 0.15)));
          // The body turns with the phone; the arms keep it in front of the face.
          p.person.yaw = yaw;
          p.person.lookTarget = shot.target;
          place();
        });
        if (keys.pressed('KeyE')) {
          s.sound('camera', p.person.position);
          const url = capture();
          if (url) { o.keep(url); finder.blink(url); }
        }
      }
    } finally {
      out = false;
      showKeyHelp(null);
      finder.show(false);
      p.person.lookTarget = null;
      loan.view(null, 0.8);
      if (p.hands.item === item) await p.hands.putDown(pocket(s, rest)).catch(() => {});
      if (p.hands.item === item) p.hands.detach();
      spec.object.visible = false;
    }
  }

  return {
    ...o.moment,
    at, radius: 10, leave: 14, repeat: true, actors: [], endings: {},
    update: () => {
      const p = player();
      view = nearestView(p.x, p.z);
      let d = Infinity;
      for (const v of VIEWS) { const e = Math.hypot(v.x - p.x, v.z - p.z); if (e < d) { d = e; near = v; } }
    },
    run: async (s) => {
      // Met within ten metres of a picture place: the prompt waits for the spot itself, and for the car to be left.
      for (;;) {
        await s.time.until(() => (view !== null && !s.car) || s.distance(at()) > 12, 1e9);
        if (!view || s.car) return null;
        const mine = view;
        let go = false;
        // The prompt waits quietly ahead of the player, wherever they stand at that spot; far
        // enough ahead that anything nearer to hand (a bench, the telescope) is offered first.
        const off = s.prompt({ id: 'phone', prompt: 'Take a picture', at: () => ahead.set(player().x + Math.sin(c.place.actors[0].person.yaw) * 1.6, groundAt(player().x, player().z) + 1.4, player().z + Math.cos(c.place.actors[0].person.yaw) * 1.6), reach: 1.8, ...(bias !== undefined ? { bias } : {}), run: () => { go = true; } });
        await s.time.until(() => go || view !== mine || !!s.car, 1e9);
        off();
        if (go) await s.borrow((loan) => frame(s, loan));
      }
    },
    reset: () => { spec.object.visible = false; },
    dispose: () => { finder.dispose(); },
  };
}
