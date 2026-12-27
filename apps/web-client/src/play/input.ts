export interface Input {
  /** Movement relative to the camera, length 0..1. */
  moveX: number;
  moveY: number;
  hurry: boolean;
  /** Look change since the last frame, radians. */
  lookX: number;
  lookY: number;
  zoom: number;
}

/** What a key or button asks for. Directions and confirm/back only matter in menus. */
export type Action = 'reply1' | 'reply2' | 'reply3' | 'journal' | 'interact' | 'keep' | 'pause' | 'restart' | 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back';

const KEYS: Record<string, Action> = {
  KeyE: 'interact', Enter: 'interact', NumpadEnter: 'interact', Space: 'interact', KeyF: 'keep', KeyP: 'pause', Escape: 'pause', KeyR: 'restart',
  Digit1: 'reply1', Digit2: 'reply2', Digit3: 'reply3', Numpad1: 'reply1', Numpad2: 'reply2', Numpad3: 'reply3', KeyJ: 'journal', KeyM: 'journal', Tab: 'journal',
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
};

/** Standard gamepad buttons: A, B, Y, Start, Back, then the d-pad. */
const PAD: [number, Action][] = [[0, 'confirm'], [1, 'back'], [3, 'keep'], [9, 'pause'], [8, 'journal'], [12, 'up'], [13, 'down'], [14, 'left'], [15, 'right']];

const DEAD = 0.16;
const dead = (v: number): number => (Math.abs(v) < DEAD ? 0 : (v - Math.sign(v) * DEAD) / (1 - DEAD));

/** The first connected pad, if any. Some browsers throw when the page is not allowed to see pads. */
function gamepad(): Gamepad | null {
  try {
    for (const p of navigator.getGamepads?.() ?? []) if (p?.connected) return p;
  } catch { /* no pads for this page */ }
  return null;
}

/** Keyboard, mouse, touch and gamepad merged into one per-frame reading. */
export class InputReader {
  sensitivity = 1;
  invertY = false;
  usingTouch = false;
  /** `pad` is true for a gamepad's own direction buttons, which also answer people. */
  onAction: (action: Action, pad?: boolean) => void = () => {};
  /** Called when the browser takes pointer lock away (Escape), so the game can pause. */
  onLockLost: () => void = () => {};
  /** Whether a click may take the cursor for looking; not while a prompt, the choice or a menu needs it. */
  canLook: () => boolean = () => true;
  private readonly held = new Set<string>();
  private lookX = 0;
  private lookY = 0;
  private zoom = 0;
  private drag = -1;
  private stick = -1;
  private stickX = 0;
  private stickY = 0;
  private origin = { x: 0, y: 0 };
  /** Last position of every pointer, since touch events carry no movement of their own. */
  private readonly last = new Map<number, { x: number; y: number }>();
  private readonly padHeld = new Set<number>();
  /** Left stick as menu directions: which way it points, and when it repeats. */
  private padDir: Action | null = null;
  private padRepeat = 0;
  private locked = false;
  private releasing = false;
  private lockLostAt = -1e9;
  /** Scripted input for automated play-tests. */
  scripted: Partial<Input> | null = null;

  constructor(private readonly surface: HTMLElement, private readonly thumb: { base: HTMLElement; knob: HTMLElement } | null) {
    addEventListener('keydown', (e) => this.key(e));
    addEventListener('keyup', (e) => this.held.delete(e.code));
    // A key let go while the window is elsewhere never sends keyup.
    addEventListener('blur', () => this.clear());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.clear(); });
    document.addEventListener('pointerlockchange', () => this.lockChanged());
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
    surface.addEventListener('pointerdown', (e) => this.down(e));
    surface.addEventListener('pointermove', (e) => this.move(e));
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) surface.addEventListener(t, (e) => this.up(e));
    surface.addEventListener('wheel', (e) => {
      e.preventDefault();
      // Lines and pages arrive as small numbers; pixels as large ones.
      const px = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      this.zoom += Math.sign(px) * Math.min(Math.abs(px) / 100, 1);
    }, { passive: false });
  }

  /** Let go of everything: keys, sticks, drags and the locked cursor. */
  release(): void {
    this.clear();
    if (document.pointerLockElement) {
      this.releasing = true;
      document.exitPointerLock();
    }
  }

  private clear(): void {
    this.held.clear();
    this.lookX = 0;
    this.lookY = 0;
    this.zoom = 0;
    this.endStick();
    this.drag = -1;
  }

  private key(e: KeyboardEvent): void {
    const target = e.target as HTMLElement;
    const field = target.closest?.('input,select,textarea');
    if (field?.closest('.screen')) {
      // Settings in a menu: arrows walk the menu and change values in one way for every control,
      // or a slider would eat Down and a tick box would trap the focus.
      const dir = e.code.startsWith('Arrow') ? KEYS[e.code] : null;
      if (dir) { e.preventDefault(); this.onAction(dir); return; }
      if ((e.code === 'Enter' || e.code === 'NumpadEnter') && !e.repeat) { e.preventDefault(); this.onAction('confirm'); return; }
    }
    // Escape still leaves the pause menu from a slider or a tick box; a list keeps it to close itself.
    if (field && !(e.code === 'Escape' && !target.closest('select'))) return;
    const onButton = target.closest?.('button');
    if (onButton && (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space')) {
      // A held key must not press the button again and again.
      if (e.repeat) e.preventDefault();
      return;
    }
    if (e.code.startsWith('Arrow') || e.code === 'Space' || (e.code === 'Tab' && !target.closest?.('.screen'))) e.preventDefault();
    const action = KEYS[e.code];
    // Pointer lock eats the Escape that ends it in some browsers and not in others: count it once.
    if (action === 'pause' && e.code === 'Escape' && performance.now() - this.lockLostAt < 600) { this.lockLostAt = -1e9; return; }
    if (action && (!e.repeat || action === 'up' || action === 'down' || action === 'left' || action === 'right')) this.onAction(action);
    if (!e.metaKey && !e.ctrlKey && !e.altKey) this.held.add(e.code);
  }

  private lockChanged(): void {
    const now = document.pointerLockElement === this.surface;
    if (this.locked && !now) {
      this.held.clear();
      if (!this.releasing) {
        this.lockLostAt = performance.now();
        this.onLockLost();
      }
    }
    this.locked = now;
    this.releasing = false;
  }

  private down(e: PointerEvent): void {
    this.usingTouch = e.pointerType === 'touch';
    this.last.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (e.pointerType === 'touch' && this.thumb && e.clientX < innerWidth * 0.42 && this.stick < 0) {
      this.stick = e.pointerId;
      this.origin = { x: e.clientX, y: e.clientY };
      this.thumb.base.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      this.thumb.base.classList.add('on');
      try { this.surface.setPointerCapture(e.pointerId); } catch { /* the finger already lifted */ }
      return;
    }
    if (e.pointerType === 'mouse' && e.button === 0 && !document.pointerLockElement && this.canLook()) {
      // Click once to look freely; Escape gives the cursor back. If the browser says no, dragging still looks.
      try {
        const asked = this.surface.requestPointerLock({ unadjustedMovement: true } as never) as unknown;
        if (asked instanceof Promise) {
          asked.catch(() => {
            // Raw movement is not offered everywhere; ask again for the ordinary kind.
            try { void Promise.resolve(this.surface.requestPointerLock()).catch(() => {}); } catch { /* drag instead */ }
          });
        }
      } catch { /* drag instead */ }
    }
    this.drag = e.pointerId;
    try { this.surface.setPointerCapture(e.pointerId); } catch { /* already locked */ }
  }

  private move(e: PointerEvent): void {
    const prev = this.last.get(e.pointerId);
    this.last.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (e.pointerId === this.stick) {
      const dx = e.clientX - this.origin.x;
      const dy = e.clientY - this.origin.y;
      const d = Math.hypot(dx, dy);
      const k = d > 56 ? 56 / d : 1;
      // A little dead zone so a resting thumb does not creep.
      const r = Math.max(0, Math.min(d, 56) - 6) / 50;
      this.stickX = d > 0 ? (dx / d) * r : 0;
      this.stickY = d > 0 ? (-dy / d) * r : 0;
      this.thumb!.knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
      return;
    }
    const locked = document.pointerLockElement === this.surface;
    if (!locked && e.pointerId !== this.drag) return;
    // Locked mice report movement; fingers and dragged mice are measured between events.
    let mx = locked ? e.movementX : prev ? e.clientX - prev.x : 0;
    let my = locked ? e.movementY : prev ? e.clientY - prev.y : 0;
    // Some browsers send one huge jump as the lock starts.
    if (Math.abs(mx) > 300 || Math.abs(my) > 300) { mx = 0; my = 0; }
    const s = (e.pointerType === 'touch' ? 0.0052 : 0.0024) * this.sensitivity;
    this.lookX += mx * s;
    this.lookY += my * s * (this.invertY ? -1 : 1);
  }

  private up(e: PointerEvent): void {
    this.last.delete(e.pointerId);
    if (e.pointerId === this.stick) this.endStick();
    if (e.pointerId === this.drag) this.drag = -1;
  }

  private endStick(): void {
    this.stick = -1;
    this.stickX = 0;
    this.stickY = 0;
    if (!this.thumb) return;
    this.thumb.base.classList.remove('on');
    this.thumb.knob.style.transform = '';
  }

  /**
   * Gamepad buttons and the stick as menu directions. Runs every frame, in menus too,
   * so a pad alone can start, pause, choose and quit.
   */
  poll(dt: number): void {
    const pad = gamepad();
    if (!pad) { this.padHeld.clear(); this.padDir = null; return; }
    for (const [i, action] of PAD) {
      const b = pad.buttons[i];
      const pressed = !!b && (b.pressed || b.value > 0.5);
      if (pressed && !this.padHeld.has(i)) this.onAction(action, i >= 12);
      if (pressed) this.padHeld.add(i); else this.padHeld.delete(i);
    }
    const x = pad.axes[0] ?? 0;
    const y = pad.axes[1] ?? 0;
    const dir: Action | null = Math.max(Math.abs(x), Math.abs(y)) < 0.6 ? null : Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : y > 0 ? 'down' : 'up';
    if (dir !== this.padDir) { this.padDir = dir; this.padRepeat = 0.4; if (dir) this.onAction(dir); }
    else if (dir && (this.padRepeat -= dt) <= 0) { this.padRepeat = 0.16; this.onAction(dir); }
  }

  read(dt: number): Input {
    const k = (a: string, b?: string): number => (this.held.has(a) || (b !== undefined && this.held.has(b)) ? 1 : 0);
    let x = k('KeyD') - k('KeyA') + this.stickX;
    let y = k('KeyW') - k('KeyS') + this.stickY;
    let hurry = k('ShiftLeft', 'ShiftRight') === 1;
    this.lookX += (k('ArrowRight') - k('ArrowLeft')) * 1.9 * dt * this.sensitivity;
    this.lookY += (k('ArrowDown') - k('ArrowUp')) * 1.2 * dt * this.sensitivity * (this.invertY ? -1 : 1);
    const pad = gamepad();
    if (pad) {
      x += dead(pad.axes[0] ?? 0);
      y -= dead(pad.axes[1] ?? 0);
      // Squared so small pushes aim finely and full pushes turn quickly.
      const rx = dead(pad.axes[2] ?? 0);
      const ry = dead(pad.axes[3] ?? 0);
      this.lookX += rx * Math.abs(rx) * 2.6 * dt * this.sensitivity;
      this.lookY += ry * Math.abs(ry) * 1.7 * dt * this.sensitivity * (this.invertY ? -1 : 1);
      hurry ||= (pad.buttons[7]?.value ?? 0) > 0.3 || (pad.buttons[10]?.pressed ?? false);
    }
    const length = Math.hypot(x, y);
    if (length > 1) { x /= length; y /= length; }
    const out: Input = { moveX: x, moveY: y, hurry, lookX: this.lookX, lookY: this.lookY, zoom: this.zoom, ...this.scripted };
    this.lookX = 0;
    this.lookY = 0;
    this.zoom = 0;
    return out;
  }
}
