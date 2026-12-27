import { Vector3, type PerspectiveCamera } from 'three';
import type { Person } from '../character/person';
import type { Motion } from '../places/place';
import { CameraRig } from '../play/camera';
import type { CollisionWorld } from '../world/collision';

/**
 * Fixed cameras round one body, for the motion labs: the same shot every time, so a motion
 * can be filmed as a contact sheet from each side and compared after every change.
 * Developer code: only the labs import it.
 */
export type View = 'side' | 'front' | 'back' | 'close' | 'top' | 'under' | 'left' | 'quarter' | 'strip' | 'game';
export const VIEWS: readonly View[] = ['side', 'front', 'back', 'close', 'top', 'under', 'left', 'quarter', 'strip', 'game'];

/** Where the camera sits for a view: [right, up, forward] metres from the pelvis in the heading's frame, then what it looks at. */
const SHOTS: Record<Exclude<View, 'game'>, { eye: [number, number, number]; at: [number, number, number]; fov: number }> = {
  side: { eye: [3.0, 0.4, 0.15], at: [0, -0.05, 0.15], fov: 40 },
  left: { eye: [-3.0, 0.4, 0.15], at: [0, -0.05, 0.15], fov: 40 },
  front: { eye: [0.2, 0.75, 2.9], at: [0, -0.1, 0], fov: 40 },
  back: { eye: [0.2, 0.95, -3.0], at: [0, -0.2, -0.3], fov: 40 },
  quarter: { eye: [2.6, 1.1, 2.4], at: [0, 0, 0.1], fov: 40 },
  close: { eye: [1.35, 0.35, 0.6], at: [0, 0.05, 0.45], fov: 40 },
  top: { eye: [0.01, 4.2, 0.2], at: [0, 0, 0.2], fov: 40 },
  under: { eye: [2.6, -0.9, 0.3], at: [0, -0.35, 0.2], fov: 44 },
  // Side on from further off; the lab holds it still in the world, so she travels through the frame.
  strip: { eye: [7.5, 0.5, 0], at: [0, 0, 0], fov: 40 },
};

const eye = new Vector3();
const at = new Vector3();

/** The same views for a body lying in water: lower and closer, level with the surface. */
const WET: typeof SHOTS = {
  side: { eye: [2.7, 0.12, 0.2], at: [0, -0.12, 0.2], fov: 40 },
  left: { eye: [-2.7, 0.12, 0.2], at: [0, -0.12, 0.2], fov: 40 },
  front: { eye: [0.15, 0.3, 3.0], at: [0, -0.1, 0.2], fov: 36 },
  back: { eye: [0.15, 0.55, -3.1], at: [0, -0.1, 0.1], fov: 36 },
  quarter: { eye: [1.9, 0.75, 2.2], at: [0, -0.1, 0.25], fov: 40 },
  close: { eye: [1.3, 0.3, 1.0], at: [0, 0.0, 0.5], fov: 40 },
  top: { eye: [0.01, 3.6, 0.2], at: [0, 0, 0.2], fov: 40 },
  under: { eye: [2.4, -0.75, 0.3], at: [0, -0.3, 0.2], fov: 44 },
  strip: { eye: [5.2, 0.25, 0], at: [0, -0.15, 0], fov: 40 },
};

/** Put `camera` on a view of `pivot` heading along `yaw`, `lift` added to every height. */
export function frame(camera: PerspectiveCamera, view: Exclude<View, 'game'>, pivot: Vector3, yaw: number, lift = 0, wet = false): void {
  const s = (wet ? WET : SHOTS)[view];
  const place = (out: Vector3, [r, u, f]: [number, number, number]): Vector3 =>
    out.set(pivot.x - Math.cos(yaw) * r + Math.sin(yaw) * f, pivot.y + u + lift, pivot.z + Math.sin(yaw) * r + Math.cos(yaw) * f);
  camera.position.copy(place(eye, s.eye));
  camera.up.set(0, 1, 0);
  if (view === 'top') camera.up.set(Math.sin(yaw), 0, Math.cos(yaw));
  camera.lookAt(place(at, s.at));
  if (camera.fov !== s.fov) { camera.fov = s.fov; camera.updateProjectionMatrix(); }
}

/**
 * The lab's camera: one of the fixed views following her, `strip` standing still where it was
 * chosen so that her travel shows, or `game`, the game's own chase camera wearing the motion's suit.
 */
export class Filmer {
  view: View;
  private readonly rig: CameraRig;
  private readonly held = new Vector3();
  private heldYaw = 0;
  private fresh = true;

  constructor(private readonly camera: PerspectiveCamera, world: CollisionWorld, view: string | null, private readonly wet = false) {
    this.rig = new CameraRig(camera, world);
    this.view = VIEWS.includes(view as View) ? (view as View) : 'side';
  }

  /** Change the view while the lab runs. */
  set(view: View): void {
    if (!VIEWS.includes(view)) return;
    this.view = view;
    this.fresh = true;
  }

  /** Aim the camera for this frame: `pivot` is what the fixed views circle, `yaw` her heading. */
  update(dt: number, person: Person, pivot: Vector3, yaw: number, motion: Motion | null, lift = 0): void {
    if (this.view === 'game') {
      this.rig.suit(motion?.camera ?? null);
      if (this.fresh) { this.rig.snap(person.position, yaw, 0.2); for (let i = 0; i < 90; i++) this.rig.update(1 / 60, person.position, 0, 0, 0, yaw, person.speed); }
      this.rig.update(dt, person.position, 0, 0, 0, yaw, person.speed);
    } else if (this.view === 'strip') {
      // Three metres ahead of where she was when it was chosen, so she comes into and crosses the frame.
      const lead = this.wet ? 1.2 : 3;
      if (this.fresh) { this.held.copy(pivot); this.held.x += Math.sin(yaw) * lead; this.held.z += Math.cos(yaw) * lead; this.heldYaw = yaw; }
      frame(this.camera, 'strip', this.held, this.heldYaw, lift, this.wet);
    } else frame(this.camera, this.view, pivot, yaw, this.view === 'under' ? lift - 0.2 : lift, this.wet);
    this.fresh = false;
  }
}

/** Numbers a tool reads beside the picture: where the pelvis and both ankles are. */
export function bodyStats(person: Person): Record<string, number> {
  const v = new Vector3();
  const round = (x: number): number => Math.round(x * 1000) / 1000;
  const pelvis = person.bone('Bip01').getWorldPosition(v).clone();
  const l = person.bone('Bip01_L_Foot').getWorldPosition(new Vector3());
  const r = person.bone('Bip01_R_Foot').getWorldPosition(new Vector3());
  const head = person.bone('Bip01_Head').getWorldPosition(new Vector3());
  return { pelvisY: round(pelvis.y), headY: round(head.y), footLY: round(l.y), footRY: round(r.y), feetApart: round(l.distanceTo(r)) };
}
