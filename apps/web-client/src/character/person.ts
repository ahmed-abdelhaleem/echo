import {
  type WebGLProgramParametersWithUniforms,
  Bone, Color, DoubleSide, Group, Matrix4, Mesh, MeshStandardMaterial, Object3D, Quaternion, SRGBColorSpace,
  Texture, TextureLoader, Vector2, Vector3, type SkinnedMesh,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { SEE_PEOPLE_GLSL, SEE_THROUGH, SEE_THROUGH_GLSL } from '../render/see-through';
import { angleTo, blend, clamp, damp, mod, sample, sampleLoop, smooth, type Clip, type ClipLibrary, type Pose } from './clips';
import { followBone } from './bounds';
import { FootPlanter } from './feet';
import { shrink, type Lean } from '../world/shrink';
import { FINGERS, Hand, type FingerPose, type JointPose } from './hands';
import { rotateWorld, setWorldQuaternion, solveTwoBone } from './ik';

export interface PersonModel {
  name: string;
  scene: Group;
}

/** Load a body and its textures. One model can be cloned into several people. */
export async function loadPersonModel(base: string, name: string, anisotropy = 4, lean: Lean | null = null): Promise<PersonModel> {
  const textures = new TextureLoader();
  const tex = async (part: string, colour: boolean): Promise<Texture | null> => {
    try {
      const t = await textures.loadAsync(`${base}${name}_${part}.webp`);
      if (colour) t.colorSpace = SRGBColorSpace;
      t.anisotropy = anisotropy;
      // Smaller pictures where asked (a body never seen from close): only then is there anything more to wait for.
      if (lean) await shrink(t, colour ? lean.colour : lean.normal);
      return t;
    } catch {
      return null;
    }
  };
  const gltf = await new GLTFLoader().loadAsync(`${base}${name}.glb`);
  const parts = new Set<string>();
  gltf.scene.traverse((o) => { if ((o as Mesh).isMesh) parts.add(((o as Mesh).material as MeshStandardMaterial).name); });
  const materials = new Map<string, MeshStandardMaterial>();
  await Promise.all([...parts].map(async (part) => {
    const hair = part.includes('opacity');
    const [map, normalMap] = await Promise.all([
      tex(hair ? 'opacity' : `${part}_color`, true),
      hair ? null : tex(`${part}_normal`, false),
    ]);
    const m = new MeshStandardMaterial({
      name: `${name}_${part}`, map, normalMap,
      roughness: part === 'head' ? 0.58 : hair ? 0.74 : 0.86,
      metalness: 0, envMapIntensity: 0.55,
    });
    if (normalMap) m.normalScale = new Vector2(0.85, 0.85);
    if (hair) {
      m.alphaTest = 0.42;
      m.side = DoubleSide;
      // Hair cards carry mixed-up normals, so some strips were lit as if they faced the
      // other way. Always shade the side the camera sees.
      m.onBeforeCompile = (s) => {
        giveView(s);
        s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          vec3 toEye = normalize( vViewPosition );
          if ( dot( normal, toEye ) < 0.0 ) normal = - normal;
          normal = normalize( normal + toEye * 0.45 );`);
      };
    } else m.onBeforeCompile = (s) => { giveView(s); };
    materials.set(part, m);
  }));
  gltf.scene.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    mesh.material = materials.get((mesh.material as MeshStandardMaterial).name)!;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
  });
  return { name, scene: gltf.scene as Group };
}

/** Lets a body thin out when it stands between the camera and whom it follows. See `see-through.ts`. */
function giveView(s: WebGLProgramParametersWithUniforms): void {
  Object.assign(s.uniforms, SEE_THROUGH);
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', `#include <common>\n${SEE_THROUGH_GLSL}\n${SEE_PEOPLE_GLSL}`)
    .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nseePeople( - vViewPosition * mat3( viewMatrix ) );');
}

interface Gait {
  clip: Clip;
  /** Clip time at which the left foot lands. */
  start: number;
  left: Uint8Array;
  right: Uint8Array;
  /** Phase where the left foot is under the body and the right is passing it: the first step from standing. */
  ready: number;
}

interface Act {
  clip: Clip;
  time: number;
  loop: boolean;
  weight: number;
  target: number;
  fade: number;
  mask?: Float32Array;
}

export type GestureKind = 'wave' | 'nod' | 'shake' | 'shrug' | 'point';

/** How a body walks: 'normal', or 'slow' for older people, shorter and gentler steps. */
export type GaitStyle = 'normal' | 'slow';

/** Walk clips per style and gait, slowest first. The stride blends the two around the current speed. */
const GAITS: Record<'f' | 'm', Record<GaitStyle, readonly string[]>> = {
  f: { normal: ['f_walk_neutral_01', 'f_walk_fast_01', 'f_run_slow_01'], slow: ['f_walk_slow_01', 'f_walk_stroll_01', 'f_walk_neutral_01'] },
  m: { normal: ['m_walk_neutral_01', 'm_walk_fast_01', 'f_run_slow_01'], slow: ['m_walk_stroll_01', 'm_walk_slow_01', 'm_walk_neutral_01'] },
};

export interface ArmTarget {
  /** 0 = follow the animation, 1 = palm exactly on target. */
  weight: number;
  /** World transform of the palm frame. */
  readonly palm: Matrix4;
  fingers: FingerPose | JointPose;
  fingerWeight: number;
  /**
   * Most the hand may tip at the wrist to make the reach, radians (WRIST_FLEX when unset). Zero
   * while it holds something, which would otherwise turn with the hand.
   */
  flex?: number;
  /**
   * Which way the elbow points, world space; unset, it hangs down, a little out and back.
   * A swimmer's elbows stay high and out while the hands sweep under the chest.
   */
  pole?: Vector3;
  /** How far the fingers close up side by side, 0..1: a swimmer's paddle rather than a spread hand. */
  together?: number;
}

/**
 * Where and how a body sits: at a car's wheel, on a bench, on a chair.
 *
 * Set `person.seat` to sit; set it to null to stand up. The body blends into a seated
 * clip over `fade` seconds, its hips go to `hip` facing `yaw`, and its ankles to `feet`
 * when given (otherwise the clip's own feet). While seated, or blending, the Person owns
 * its position and yaw: to carry it along (a moving car) change `hip`, `yaw` and `feet`
 * in place every frame before `update`. Hands stay free for `arms.L/R` targets, e.g. on a
 * wheel. To get out, `place()` the body where it should stand, then set `seat = null`:
 * it rises from the seat to that spot over the same fade. A spot further than
 * `RISE_REACH` from the seat is not a getting up but a move (a story putting somebody
 * back home): the body is put there standing at once.
 */
export interface Seat {
  /** World position of the pelvis. */
  hip: Vector3;
  yaw: number;
  /** World ankle positions. */
  feet?: { L: Vector3; R: Vector3 };
  /** Seated clip to hold; defaults to a calm sitting idle. */
  clip?: string;
  /** Seconds to sit down or get up; default 0.7. */
  fade?: number;
  // The fields below make a seat a carriage: something other than the legs carries the pelvis
  // and the feet (water, skates, the ground). src/motion builds on them. All are read every
  // frame from the live object, so a motion animates them in place.
  /**
   * Whole-body rotation about the pinned pelvis, radians, scaled in with the blend. `pitch`
   * tips the body forward about its right-left axis (1.57 lies face down, -1.57 on the back);
   * `roll` then turns it about the horizontal heading, positive toward the body's right.
   */
  tilt?: { pitch: number; roll: number };
  /** Which way each knee points (pole direction, world space); default is forward and up, tipped with `tilt` on a carriage. */
  knee?: { L: Vector3; R: Vector3 };
  /** World yaw of each foot: the foot is laid flat on the floor along it, as a blade on ice. */
  turn?: { L: number; R: number };
  /** With `turn`: each foot rolled about its length, radians, positive onto its inside edge. */
  edge?: { L: number; R: number };
  /** On a carriage: each ankle stretched, radians; positive points the toes, negative pulls them up. With `turn` the foot is laid flat first and then pointed (a skate trailing toe-down behind). */
  point?: { L: number; R: number };
  /** Without `turn`, on a carriage: each foot turned out about its shin, radians (a breaststroke kick's feet). */
  splay?: { L: number; R: number };
  /**
   * On a carriage: how the trunk bends over the pelvis, radians, in the body's own frame (before
   * `tilt`), shared up the spine so the back curves rather than hinges. `bend` folds forward
   * (negative arches the back), `side` bends toward the body's right, `twist` turns the chest to
   * its left. `shrug` lifts each shoulder toward the ear and `reach` brings it forward, radians
   * at the collarbone.
   */
  trunk?: { bend: number; side: number; twist: number; shrug?: { L: number; R: number }; reach?: { L: number; R: number } };
  /**
   * On a carriage: the head on the chest, radians, instead of a look target: `pitch` nods
   * (negative lifts the chin), `yaw` turns to the body's left, `roll` tips toward its right.
   * A swimmer's head is part of her stroke, not something that looks about.
   */
  head?: { pitch: number; yaw?: number; roll?: number };
  /** The standing pose stays as the base instead of a seated clip, the standing hips land on `hip`, and whoever steers owns the speed. */
  carried?: boolean;
  /** On a carriage: a clip held as the base pose at `time` (looped) instead of the standing idle, wholly or (upper) above the hips. */
  pose?: { clip: string; time: number; weight?: number; upper?: boolean };
}

const FORWARD = new Vector3();
const RIGHT = new Vector3();
const v1 = new Vector3();
const v2 = new Vector3();
const v3 = new Vector3();
const q1 = new Quaternion();
const q2 = new Quaternion();
const q3 = new Quaternion();
const m1 = new Matrix4();
const m2 = new Matrix4();
const scl = new Vector3();
// Scratch for the arm solvers, which run every frame and must not allocate.
const goalP = new Vector3();
const goalQ = new Quaternion();
const poleV = new Vector3();
const kneeV = new Vector3();
const shrugV = new Vector3();
const upV = new Vector3();
const fingV = new Vector3();
const palmV = new Vector3();
const crossV = new Vector3();
const flexU = new Vector3();
const flexS = new Vector3();
const flexP = new Vector3();
const flexQ = new Quaternion();
const flexM = new Matrix4();
const ONE3 = new Vector3(1, 1, 1);
// Scratch for the carriage: each foot's orientation before the body is tipped.
const footQ = { L: new Quaternion(), R: new Quaternion() };
const footH = { L: 0, R: 0 };
const tiltQ = new Quaternion();
/**
 * Most the hand may tip at the wrist, radians, so the wrist rather than the back takes up the
 * last few centimetres of a reach down to a table.
 */
export const WRIST_FLEX = 1.2;
const UP = new Vector3(0, 1, 0);
/**
 * Furthest a body rises from a seat to where it is placed, metres. Getting out of a car is
 * about 1.1 m. Further than this, the glide from the seat left the hips pinned behind the
 * body (several metres for some 40 frames, 100 under the crowd's slower posing).
 */
export const RISE_REACH = 1.8;
const CONTACT_SAMPLES = 60;
/** Bone names per side, built once: the per-frame solvers must not build strings. */
const SIDES = ['L', 'R'] as const;
/** How a look is shared between neck and head. */
const LOOK_SHARE = [['Bip01_Neck', 0.35], ['Bip01_Head', 0.65]] as const;
/** How a bend (share) and a turn of the chest are shared down the spine. */
const SPINE_SHARE = [['Bip01_Spine', 0.42, 0.2], ['Bip01_Spine1', 0.33, 0.35], ['Bip01_Spine2', 0.25, 0.45]] as const;
/**
 * Three keeps every object's `rotation` (angles) in step with its `quaternion`: each change of
 * the quaternion works the angles out again (a matrix, an arcsine, two arctangents). A body's
 * bones are turned by quaternion only, some 600 times a body a frame, and nobody reads their
 * angles but the odd nudge (`bone.rotation.z += …`). So for a bone the angles are worked out
 * when they are read: `x`, `y` and `z` first bring them up to date. Setting them, or any of the
 * Euler's own setters, turns the quaternion at once, as before.
 */
export function lazyAngles(bone: Object3D): void {
  type Raw = { _x: number; _y: number; _z: number; _onChangeCallback(): void };
  const q = bone.quaternion;
  const e = bone.rotation;
  const raw = e as unknown as Raw;
  let stale = false;
  q._onChange(() => { stale = true; });
  e._onChange(() => { stale = false; q.setFromEuler(e, false); });
  const sync = (): void => {
    if (!stale) return;
    stale = false;
    e.setFromQuaternion(q, undefined, false);
  };
  for (const k of ['_x', '_y', '_z'] as const) {
    Object.defineProperty(e, k.slice(1), {
      configurable: true,
      get: (): number => { sync(); return raw[k]; },
      set: (v: number): void => { sync(); raw[k] = v; raw._onChangeCallback(); },
    });
  }
}

/**
 * How a carriage's trunk bend is shared up the spine. The lowest joint carries the thighs on
 * this skeleton, so it takes the least. `src/motion/carriage.ts` predicts the shoulders with
 * the same shares.
 */
export const TRUNK_SHARE = [['Bip01_Spine', 0.2], ['Bip01_Spine1', 0.4], ['Bip01_Spine2', 0.4]] as const;
const SIDE_BONE = {
  L: { Clavicle: 'Bip01_L_Clavicle', UpperArm: 'Bip01_L_UpperArm', Forearm: 'Bip01_L_Forearm', Thigh: 'Bip01_L_Thigh', Calf: 'Bip01_L_Calf', Foot: 'Bip01_L_Foot' },
  R: { Clavicle: 'Bip01_R_Clavicle', UpperArm: 'Bip01_R_UpperArm', Forearm: 'Bip01_R_Forearm', Thigh: 'Bip01_R_Thigh', Calf: 'Bip01_R_Calf', Foot: 'Bip01_R_Foot' },
} as const;

export class Person {
  readonly object = new Group();
  readonly left: Hand;
  readonly right: Hand;
  readonly feet: FootPlanter;
  readonly head: Object3D;
  readonly armLength: number;
  /**
   * The body as it stands at rest, measured once from its bind pose (later the skeleton holds
   * whatever pose it was last given): pelvis and ankle heights over the floor, the left shoulder
   * joint from the pelvis (out to the side, up, forward), the hip joint's distance out from the
   * midline, and the straight leg from hip joint to ankle. Carriages scale their poses by it.
   */
  readonly rest: {
    hip: number; ankle: number; shoulder: { out: number; up: number; fwd: number }; hipOut: number; leg: number;
    /** The three spine joints a carriage's trunk bends at, each from the pelvis: up and forward. */
    spine: readonly { up: number; fwd: number }[];
    /** Where the left collarbone starts, and the head's joint, from the pelvis. */
    collar: { out: number; up: number; fwd: number };
    head: { up: number; fwd: number };
  };
  readonly arms: { L: ArmTarget; R: ArmTarget };
  /** Forward bend in radians and how far the hips sink, for reaching low things. */
  lean = 0;
  drop = 0;
  /** How far the hips move forward over the feet for a long reach, metres (about 0.07 at most). */
  shift = 0;
  /**
   * How far the body would like to stand further in toward what the hands are reaching for,
   * metres: a half step. Whoever moves the body (the walker) takes it where there is room.
   */
  stepIn = 0;
  /** How far the body still has to step back, metres; the walker takes it and counts it down. */
  stepOut = 0;
  /** Sideways turn of the torso toward something, radians. */
  twist = 0;
  /** How far each shoulder comes forward on the collarbone for a reach, metres (about 0.06 at most). */
  readonly protract = { L: 0, R: 0 };
  /** How far each shoulder drops on the collarbone for a reach down to a table, metres (about 0.05 at most). */
  readonly depress = { L: 0, R: 0 };
  /** Where to look; null looks ahead. */
  lookTarget: Vector3 | null = null;
  /**
   * How far the body still has to turn to the heading it wants, radians, set by whoever steers
   * it before each update. The eyes and head go first into a turn; the body follows.
   */
  turnLead = 0;
  lookStrength = 1;
  speed = 0;
  yaw = 0;
  ground: (x: number, z: number) => number = () => 0;
  /** Seated pose, or null standing. See `Seat`. */
  seat: Seat | null = null;

  private readonly bones: (Bone | undefined)[];
  private readonly byName = new Map<string, Bone>();
  private readonly pose: Pose;
  private readonly scratch: Pose;
  private readonly walkPose: Pose;
  private gaits: Gait[] = [];
  private gaitStyle: GaitStyle = 'normal';
  private readonly acts: Act[] = [];
  private phase = 0.25;
  private idleTime: number;
  private moveBlend = 0;
  /** Speed the gait blend follows. Eased, so a sudden stop does not swap clips and lurch the hips. */
  private gaitSpeed = 0.3;
  private blinkIn = 2;
  private blink = 0;
  private gazeYaw = 0;
  private gazePitch = 0;
  private eyeYaw = 0;
  private eyePitch = 0;
  private readonly eyes: Bone[] = [];
  private readonly idle: Clip;
  private readonly hipScale: number;
  private readonly lidTop: { bone: Bone; rest: Quaternion }[] = [];
  /** 0 standing .. 1 seated. */
  private sitBlend = 0;
  private sitTime = 0;
  /** The seat being blended in or out of, kept after `seat` is cleared. */
  private sitOn: Seat | null = null;
  private readonly sitFrom = new Vector3();
  private sitFromYaw = 0;
  private sitWas: Seat | null = null;
  /** How a carriage tipped the body this frame (`tipped`), for the look that follows. */
  private readonly tipQ = new Quaternion();
  private tipped = false;
  /** How a carriage bent the trunk this frame, in the body's own frame. */
  private readonly trunkQ = new Quaternion();
  private trunked = false;
  /** A carriage's own word on the head this frame, or null. */
  private headSet: Seat['head'] | null = null;
  private headK = 0;
  /** Each foot's side-to-side axis in its own space, the hinge a pointed toe turns about. */
  private readonly footAcross = { L: new Vector3(), R: new Vector3() };

  constructor(readonly model: PersonModel, readonly clips: ClipLibrary, readonly style: 'f' | 'm', options: { gait?: GaitStyle; /** Cull the body with bounds that follow its pelvis (the new open places); left out, never culled, as in Harbor. */ bounds?: boolean } = {}) {
    const body = cloneSkinned(model.scene) as Group;
    this.object.add(body);
    this.object.name = model.name;
    body.traverse((o) => { if (o.name.startsWith('Bip01')) this.byName.set(o.name, o as Bone); });
    this.object.updateMatrixWorld(true);
    this.bounded = !!options.bounds;
    if (options.bounds) {
      const pelvis = this.byName.get('Bip01_Pelvis') ?? this.byName.get('Bip01');
      if (pelvis) body.traverse((o) => { if ((o as SkinnedMesh).isSkinnedMesh) followBone(o as SkinnedMesh, pelvis); });
    }
    this.bones = clips.bones.map((n) => this.byName.get(n));
    const hipHeight = this.bone('Bip01').position.y;
    const find = (n: string): Object3D | undefined => this.byName.get(n);
    this.left = new Hand(this.bone('Bip01_L_Hand'), 'L', find);
    this.right = new Hand(this.bone('Bip01_R_Hand'), 'R', find);
    this.head = this.bone('Bip01_Head');
    const at = (n: string): Vector3 => this.bone(n).getWorldPosition(new Vector3());
    this.armLength = at('Bip01_R_UpperArm').distanceTo(at('Bip01_R_Forearm')) + at('Bip01_R_Forearm').distanceTo(at('Bip01_R_Hand'));
    {
      // Facing +Z, the body's left is +X.
      const hips = at('Bip01');
      const shoulder = at('Bip01_L_UpperArm').sub(hips);
      const base = this.object.position.y;
      this.rest = {
        hip: hipHeight, ankle: at('Bip01_L_Foot').y - base,
        shoulder: { out: Math.abs(shoulder.x), up: shoulder.y, fwd: shoulder.z },
        hipOut: Math.abs(at('Bip01_L_Thigh').x - hips.x),
        leg: at('Bip01_L_Thigh').distanceTo(at('Bip01_L_Calf')) + at('Bip01_L_Calf').distanceTo(at('Bip01_L_Foot')),
        spine: TRUNK_SHARE.map(([n]) => { const p = at(n).sub(hips); return { up: p.y, fwd: p.z }; }),
        collar: ((p) => ({ out: Math.abs(p.x), up: p.y, fwd: p.z }))(at('Bip01_L_Clavicle').sub(hips)),
        head: ((p) => ({ up: p.y, fwd: p.z }))(at('Bip01_Head').sub(hips)),
      };
    }
    for (const n of ['Bip01_LEye', 'Bip01_REye']) {
      const bone = this.byName.get(n);
      if (bone) this.eyes.push(bone);
    }
    for (const n of ['Bip01_REyeBlinkTop', 'Bip01_LEyeBlinkTop']) {
      const bone = this.byName.get(n);
      if (bone) this.lidTop.push({ bone, rest: bone.quaternion.clone() });
    }
    const arm = (): ArmTarget => ({ weight: 0, palm: new Matrix4(), fingers: FINGERS.relaxed, fingerWeight: 0 });
    this.arms = { L: arm(), R: arm() };
    this.feet = new FootPlanter((n) => this.bone(n));
    for (const side of SIDES) {
      const toward = at(`Bip01_${side}_Toe0`).sub(at(SIDE_BONE[side].Foot)).setY(0).normalize();
      this.footAcross[side].crossVectors(UP, toward).applyQuaternion(this.bone(SIDE_BONE[side].Foot).getWorldQuaternion(new Quaternion()).invert()).normalize();
    }
    this.pose = clips.createPose();
    this.scratch = clips.createPose();
    this.walkPose = clips.createPose();
    this.idle = clips.get(`${style}_idle_neutral_01`);
    // Fit the performer's hip height to this body.
    this.hipScale = hipHeight / this.idle.hip[1];
    this.idleTime = (model.name.length * 3.7) % this.idle.duration;
    this.gaits = this.analyseGaits('normal');
    this.gait = options.gait ?? 'normal';
    this.trustBones();
  }

  /** Culled with bounds that follow the pelvis: a body of the new open places (see `bounds` in the constructor's options). */
  readonly bounded: boolean;

  /** True between the whole-body matrix update in `update` and its end: see `trustBones`. */
  private posing = false;

  /**
   * While a body is posed, every step that turns or moves a bone refreshes the world matrices
   * below it at once (`rotateWorld`, `updateMatrixWorld(true)`), so a bone's world matrix is
   * always current when it is read. Three does not know that: each `getWorldPosition` and
   * `getWorldQuaternion` walks up to the scene composing and multiplying every ancestor again,
   * some 400 times a body a frame, a third of what posing a body cost. During `update` that walk
   * is left out; at any other time (a story reading a hand after moving the body) it is three's own.
   * The result is the same to the bit: `?bones=check` (dev) does the walk as well and reports
   * any matrix it changes.
   */
  private trustBones(): void {
    const walk = Object3D.prototype.updateWorldMatrix;
    const check = import.meta.env?.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).get('bones') === 'check';
    const posing = (): boolean => this.posing;
    const who = this.model.name;
    const quick = function (this: Object3D, parents: boolean, children: boolean): void {
      if (!posing() || children) { walk.call(this, parents, children); return; }
      if (!check) return;
      const before = this.matrixWorld.elements.slice();
      walk.call(this, parents, children);
      const now = this.matrixWorld.elements;
      for (let i = 0; i < 16; i++) if (now[i] !== before[i]) { console.error(`bones: ${who} ${this.name} was read before its world matrix was current`, new Error().stack); break; }
    };
    this.object.traverse((o) => {
      o.updateWorldMatrix = quick;
      if ((o as Bone).isBone) lazyAngles(o);
    });
  }

  /** How this body walks. 'slow' needs the slow and stroll clips; without them it stays 'normal'. */
  get gait(): GaitStyle { return this.gaitStyle; }
  set gait(g: GaitStyle) {
    if (g === this.gaitStyle || !GAITS[this.style][g].every((n) => this.clips.has(n))) return;
    this.gaitStyle = g;
    // Analysing poses the skeleton; the next update writes the real pose again.
    this.gaits = this.analyseGaits(g);
    this.gaitSpeed = Math.min(this.gaitSpeed, this.gaits[this.gaits.length - 1].clip.speed);
  }

  private analyseGaits(g: GaitStyle): Gait[] {
    return GAITS[this.style][g].map((n) => this.analyse(this.clips.get(n))).sort((a, b) => a.clip.speed - b.clip.speed);
  }

  // ---------------------------------------------------------------- gestures
  // Small, prop-free gestures built on the bones over whatever the body is doing. Each
  // returns its length in seconds; a new one replaces any still running. Arm gestures
  // only use a hand that is free (not reaching or holding), and are skipped otherwise.

  /** A raised hand, side to side, at head height. */
  wave(side: 'L' | 'R' = 'R'): number { return this.gest('wave', 2.0, side); }
  /** Two small nods: yes, or I see. */
  nod(): number { return this.gest('nod', 1.0); }
  /** A slow shake of the head: no, or I don't know. */
  shake(): number { return this.gest('shake', 1.3); }
  /** Shoulders up and a tilt of the head. */
  shrug(): number { return this.gest('shrug', 1.4); }
  /** Point at a world position with whichever hand is on that side, unless told. */
  point(at: Vector3, side?: 'L' | 'R'): number {
    if (!side) {
      v1.subVectors(at, this.object.position);
      // Toward the person's right is (-cos yaw, sin yaw).
      side = -v1.x * Math.cos(this.yaw) + v1.z * Math.sin(this.yaw) >= 0 ? 'R' : 'L';
    }
    return this.gest('point', 2.0, side, at);
  }
  get gesturing(): boolean { return this.gesture !== null; }

  private gesture: { kind: GestureKind; time: number; duration: number; side: 'L' | 'R'; at: Vector3 } | null = null;
  private readonly gestureArm: ArmTarget = { weight: 0, palm: new Matrix4(), fingers: FINGERS.relaxed, fingerWeight: 0 };

  private gest(kind: GestureKind, duration: number, side: 'L' | 'R' = 'R', at?: Vector3): number {
    this.endGesture();
    this.gesture = { kind, time: 0, duration, side, at: (at ?? new Vector3()).clone() };
    return duration;
  }

  private endGesture(): void {
    const g = this.gesture;
    if (!g) return;
    this.gesture = null;
    const arm = this.arms[g.side];
    if ((g.kind === 'wave' || g.kind === 'point') && arm.weight < 0.05) { arm.fingers = FINGERS.relaxed; arm.fingerWeight = 0; }
  }

  private gestureBody(dt: number): void {
    const g = this.gesture;
    if (!g) return;
    g.time += dt;
    if (g.time >= g.duration) { this.endGesture(); return; }
    const u = g.time / g.duration;
    this.forward(FORWARD);
    RIGHT.crossVectors(UP, FORWARD);
    const head = (pitch: number, yaw: number, roll: number): void => {
      for (const [name, share] of [['Bip01_Neck', 0.4], ['Bip01_Head', 0.6]] as const) {
        q3.setFromAxisAngle(RIGHT, pitch * share).multiply(q1.setFromAxisAngle(UP, yaw * share)).multiply(q2.setFromAxisAngle(FORWARD, roll * share));
        rotateWorld(this.bone(name), q3);
      }
    };
    if (g.kind === 'nod') head(0.075 * (1 - Math.cos(u * Math.PI * 4)) * smooth((1 - u) / 0.2), 0, 0);
    else if (g.kind === 'shake') head(0.02, 0.15 * Math.sin(u * Math.PI * 3) * smooth(u / 0.1) * smooth((1 - u) / 0.15), 0);
    else if (g.kind === 'shrug') {
      // Up quickly, held a moment, down slower.
      const k = smooth(u / 0.25) * smooth((1 - u) / 0.45);
      head(-0.03 * k, 0, 0.09 * k);
      for (const side of SIDES) {
        const clavicle = this.byName.get(SIDE_BONE[side].Clavicle);
        if (!clavicle) continue;
        clavicle.getWorldPosition(v1);
        this.bone(SIDE_BONE[side].UpperArm).getWorldPosition(v2);
        v3.crossVectors(v2.sub(v1), UP);
        if (v3.lengthSq() > 1e-8) rotateWorld(clavicle, q3.setFromAxisAngle(v3.normalize(), 0.2 * k));
      }
    }
  }

  /** The arm half of a wave or a point, solved like any other arm target. */
  private gestureHand(): void {
    const g = this.gesture;
    if (!g || (g.kind !== 'wave' && g.kind !== 'point')) return;
    const arm = this.arms[g.side];
    if (arm.weight > 0.05) return;
    const hand = g.side === 'L' ? this.left : this.right;
    const u = g.time / g.duration;
    const k = smooth(g.time / 0.45) * smooth((g.duration - g.time) / 0.5);
    this.forward(FORWARD);
    const out = v3.set(-FORWARD.z, 0, FORWARD.x).multiplyScalar(g.side === 'R' ? 1 : -1);
    const shoulder = this.bone(SIDE_BONE[g.side].UpperArm).getWorldPosition(v1);
    const along = new Vector3();
    const facing = new Vector3();
    const at = v2;
    if (g.kind === 'wave') {
      // Palm to the front, beside the head, swinging gently from the elbow.
      const swing = Math.sin(Math.max(0, g.time - 0.35) * Math.PI * 2 * 1.6) * smooth((g.time - 0.35) / 0.3);
      at.copy(shoulder).addScaledVector(out, 0.27 + 0.04 * swing).addScaledVector(UP, 0.2).addScaledVector(FORWARD, 0.16);
      along.copy(UP).addScaledVector(out, 0.2 + 0.32 * swing).normalize();
      facing.copy(FORWARD);
    } else {
      // The arm along the line to the target, turned no further than the side.
      along.subVectors(g.at, shoulder);
      const flat = Math.hypot(along.x, along.z);
      let yaw = angleTo(this.yaw, Math.atan2(along.x, along.z));
      yaw = clamp(yaw, g.side === 'R' ? -1.4 : -0.35, g.side === 'R' ? 0.35 : 1.4);
      const pitch = clamp(Math.atan2(along.y, flat), -0.6, 0.6);
      along.set(Math.sin(this.yaw + yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(this.yaw + yaw) * Math.cos(pitch));
      at.copy(shoulder).addScaledVector(along, this.armLength * 0.86);
      // Palm down and a little inward.
      facing.set(0, -1, 0).addScaledVector(out, -0.4);
    }
    facing.addScaledVector(along, -facing.dot(along)).normalize();
    this.gestureArm.palm.makeBasis(new Vector3().crossVectors(along, facing), along, facing).setPosition(at);
    this.gestureArm.weight = k;
    arm.fingers = g.kind === 'point' ? FINGERS.point : FINGERS.open;
    arm.fingerWeight = k;
    if (u > 0) this.solveArm(hand, this.gestureArm, g.side === 'L' ? 1 : -1, false);
  }

  bone(name: string): Bone {
    const b = this.byName.get(name);
    if (!b) throw new Error(`Missing bone ${name}`);
    return b;
  }

  get position(): Vector3 { return this.object.position; }

  /** How far into a seated pose the body is, 0..1. */
  get seated(): number { return this.sitBlend; }

  place(x: number, z: number, yaw: number): void {
    if ((this.sitOn || this.sitBlend > 0) && Math.hypot(x - this.object.position.x, z - this.object.position.z) > RISE_REACH) {
      // Moved, not getting up: standing at once. Still seated, it sits down afresh from here.
      this.sitBlend = 0;
      this.sitOn = null;
      this.sitWas = null;
    }
    this.object.position.set(x, this.ground(x, z), z);
    this.yaw = yaw;
    this.speed = 0;
    this.moveBlend = 0;
    this.gaitSpeed = 0.3;
    this.object.rotation.y = yaw;
    this.feet.reset();
  }

  /** Blend a performance over the body. Returns its duration in seconds. */
  play(name: string, options: { loop?: boolean; fade?: number; upperBody?: boolean; from?: number } = {}): number {
    const clip = this.clips.get(name);
    for (const a of this.acts) { a.target = 0; a.fade = options.fade ?? 0.35; }
    this.acts.push({
      clip, time: options.from ?? 0, loop: options.loop ?? false, weight: 0, target: 1, fade: options.fade ?? 0.35,
      mask: options.upperBody ? this.upperBodyMask() : undefined,
    });
    return clip.duration;
  }

  stopActs(fade = 0.4): void {
    for (const a of this.acts) { a.target = 0; a.fade = fade; }
  }

  headPosition(out: Vector3): Vector3 {
    return this.head.getWorldPosition(out).addScaledVector(UP, 0.09);
  }

  forward(out: Vector3): Vector3 { return out.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }

  setTint(part: string, colour: Color): void {
    this.object.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const mat = mesh.material as MeshStandardMaterial;
      if (mat.name.endsWith(part)) {
        const own = mat.clone();
        // Not copied by clone().
        own.onBeforeCompile = mat.onBeforeCompile;
        own.color.copy(colour);
        mesh.material = own;
      }
    });
  }

  update(dt: number): void {
    // Time never runs backwards for a body: its springs (planted feet, the hips over them) are
    // exponentials of `dt`, and one step of -0.5 s threw the hips 7 m from the feet for good.
    if (!(dt > 0)) dt = 0;
    this.tipped = false;
    this.trunked = false;
    this.headSet = null;
    this.followSeat(dt);
    this.object.rotation.y = this.yaw;
    const moving = this.speed > 0.12 && this.sitBlend < 0.01;
    // Settle out of the walk gently, so the feet have time to step together under the body.
    this.moveBlend = damp(this.moveBlend, moving ? 1 : 0, moving ? 14 : 5, dt);
    this.idleTime += dt;
    sampleLoop(this.idle, this.idleTime, this.pose);
    let contactL = true;
    let contactR = true;
    if (this.moveBlend > 0.002) {
      [contactL, contactR] = this.stride(dt, moving);
      blend(this.pose, this.walkPose, smooth(this.moveBlend), this.pose);
    } else {
      this.phase = this.gaits[0].ready;
      this.gaitSpeed = 0.3;
    }
    for (const act of this.acts) {
      act.time += dt;
      if (!act.loop && act.time > act.clip.duration - act.fade) act.target = 0;
      // A zero fade is a cut; dividing by it would turn a settled weight into NaN (0 * Infinity).
      act.weight = clamp(act.weight + (Math.sign(act.target - act.weight) * dt) / Math.max(act.fade, 1e-4), 0, 1);
      if (act.loop) sampleLoop(act.clip, act.time, this.scratch); else sample(act.clip, act.time, this.scratch);
      blend(this.pose, this.scratch, smooth(act.weight), this.pose, act.mask);
    }
    for (let i = this.acts.length - 1; i >= 0; i--) if (this.acts[i].weight <= 0 && this.acts[i].target === 0) this.acts.splice(i, 1);
    const sit = this.sitOn;
    if (sit?.carried) {
      // A carriage keeps the standing pose as its base, or holds the clip it is given.
      if (sit.pose && this.sitBlend > 0) {
        sampleLoop(this.clips.get(sit.pose.clip), sit.pose.time, this.scratch);
        blend(this.pose, this.scratch, smooth(this.sitBlend) * clamp(sit.pose.weight ?? 1, 0, 1), this.pose, sit.pose.upper ? this.upperBodyMask() : undefined);
      }
    } else if (sit && this.sitBlend > 0) {
      sampleLoop(this.clips.get(sit.clip ?? (this.style === 'f' ? 'f_sit_chair_idle_neutral_01' : 'm_sit_table_idle_neutral_01')), this.sitTime, this.scratch);
      blend(this.pose, this.scratch, smooth(this.sitBlend), this.pose);
    }

    this.write();
    // Whatever carries the body first (a cart, a boat), so that every matrix below is current from here on.
    this.object.parent?.updateWorldMatrix(true, false);
    this.object.updateMatrixWorld(true);
    this.posing = true;
    try {
      this.feet.capture(this.yaw);
      this.breathe();
      this.bendBody();
      this.reachShoulders();
      if (sit && this.sitBlend > 0.02) this.sitLegs(sit);
      else this.feet.update(dt, moving, contactL, contactR, this.ground, this.object.position.y);
      this.gaze(dt);
      this.gestureBody(dt);
      this.restArm(this.left, this.arms.L, 1);
      this.restArm(this.right, this.arms.R, -1);
      this.solveArm(this.left, this.arms.L, 1);
      this.gestureHand();
      this.solveArm(this.right, this.arms.R, -1);
      this.blinkEyes(dt);
    } finally {
      this.posing = false;
    }
  }

  /** Blend toward or away from the seat and carry the body with it. */
  private followSeat(dt: number): void {
    if (this.seat !== this.sitWas) {
      // Sitting down starts from wherever the body stands; getting up ends where it was placed.
      this.sitFrom.copy(this.object.position);
      this.sitFromYaw = this.yaw;
      if (this.seat) this.sitOn = this.seat;
      if (this.seat && this.sitBlend < 0.01) this.sitTime = (this.model.name.length * 5.3) % 20;
      this.sitWas = this.seat;
    }
    const sit = this.sitOn;
    if (!sit) return;
    this.sitTime += dt;
    this.sitBlend = clamp(this.sitBlend + (this.seat ? dt : -dt) / Math.max(sit.fade ?? 0.7, 1e-4), 0, 1);
    const k = smooth(this.sitBlend);
    // Feet under the seated hips, so the clip's own hips land on `hip`. A carriage holds the
    // standing body, so it is the standing hips that go there.
    const hipHeight = sit.carried ? this.idle.hip[1] : this.clips.get(sit.clip ?? (this.style === 'f' ? 'f_sit_chair_idle_neutral_01' : 'm_sit_table_idle_neutral_01')).hip[1];
    v1.set(sit.hip.x, sit.hip.y - hipHeight * this.hipScale, sit.hip.z);
    this.object.position.lerpVectors(this.sitFrom, v1, k);
    this.yaw = this.sitFromYaw + angleTo(this.sitFromYaw, sit.yaw) * k;
    // Whatever carries the body (water, blades) sets its speed.
    if (!sit.carried) this.speed = 0;
    if (this.sitBlend === 0 && !this.seat) { this.sitOn = null; this.feet.reset(); }
  }

  /** Pin the pelvis to the seat and the ankles to the floor of it. */
  private sitLegs(sit: Seat): void {
    const k = smooth(this.sitBlend);
    const hips = this.bones[0]!;
    hips.getWorldPosition(v1);
    v2.copy(sit.hip).sub(v1).multiplyScalar(k);
    if (v2.lengthSq() > 1e-8) {
      const parent = hips.parent!;
      v3.copy(v1);
      parent.worldToLocal(v3);
      v1.add(v2);
      parent.worldToLocal(v1);
      hips.position.add(v1.sub(v3));
      hips.updateMatrixWorld(true);
    }
    this.forward(FORWARD);
    RIGHT.crossVectors(UP, FORWARD);
    this.bendTrunk(sit, k);
    const tilted = this.tiltBody(sit, k);
    if (sit.carried && sit.head) { this.headSet = sit.head; this.headK = k; }
    if (this.trunked) {
      // The head looks from where the chest now points.
      this.tipQ.copy(tilted ? tiltQ : q1.identity()).multiply(this.trunkQ);
      this.tipped = true;
    }
    if (!sit.feet) return;
    for (const side of SIDES) {
      const foot = this.bone(SIDE_BONE[side].Foot);
      foot.getWorldQuaternion(q2);
      const goal = foot.getWorldPosition(v1).lerp(sit.feet[side], k);
      const knee = sit.knee?.[side];
      // Knees up and forward, as they are on a seat; on a carriage, forward of the tipped body.
      if (knee) v2.copy(knee).normalize();
      else v2.copy(FORWARD).addScaledVector(UP, 0.6).normalize();
      if (!knee && tilted) v2.applyQuaternion(tiltQ);
      solveTwoBone(this.bone(SIDE_BONE[side].Thigh), this.bone(SIDE_BONE[side].Calf), foot, goal, v2);
      if (sit.turn) {
        this.layFoot(foot, side, sit.turn[side], sit.edge?.[side] ?? 0, k);
        const point = (sit.point?.[side] ?? 0) * k;
        if (Math.abs(point) > 1e-4) rotateWorld(foot, q1.setFromAxisAngle(v3.copy(this.footAcross[side]).applyQuaternion(foot.getWorldQuaternion(q3)).normalize(), point));
      } else if (sit.carried) {
        // The foot stays as it was on the shin (it turns out with the knee) and points as asked.
        const point = (sit.point?.[side] ?? 0) * k;
        if (Math.abs(point) > 1e-4) rotateWorld(foot, q1.setFromAxisAngle(v3.copy(this.footAcross[side]).applyQuaternion(foot.getWorldQuaternion(q3)).normalize(), point));
        const splay = (sit.splay?.[side] ?? 0) * k;
        if (Math.abs(splay) > 1e-4) {
          // About the shin, toes away from the other foot.
          foot.getWorldPosition(v3).sub(this.bone(SIDE_BONE[side].Calf).getWorldPosition(v2)).normalize();
          rotateWorld(foot, q1.setFromAxisAngle(v3, splay * (side === 'L' ? -1 : 1)));
        }
      } else setWorldQuaternion(foot, q2);
    }
  }

  /** Curve the spine and set the shoulders as the carriage asks, in the body's own frame. */
  private bendTrunk(sit: Seat, k: number): void {
    const t = sit.trunk;
    if (!sit.carried || !t) return;
    this.trunkQ.identity();
    if (Math.abs(t.bend) + Math.abs(t.side) + Math.abs(t.twist) > 1e-5) {
      for (const [name, share] of TRUNK_SHARE) {
        const a = share * k;
        q3.setFromAxisAngle(FORWARD, t.side * a).multiply(q1.setFromAxisAngle(UP, t.twist * a)).multiply(q1.setFromAxisAngle(RIGHT, t.bend * a));
        rotateWorld(this.bone(name), q3);
        this.trunkQ.premultiply(q3);
      }
      this.trunked = true;
    }
    if (!t.shrug && !t.reach) return;
    // The collarbones turn about the chest's own axes: up toward the ear, forward round the ribs.
    v2.copy(FORWARD).applyQuaternion(this.trunkQ);
    v3.copy(UP).applyQuaternion(this.trunkQ);
    for (const side of SIDES) {
      const clavicle = this.byName.get(SIDE_BONE[side].Clavicle);
      const up = (t.shrug?.[side] ?? 0) * k;
      const fwd = (t.reach?.[side] ?? 0) * k;
      if (!clavicle || Math.abs(up) + Math.abs(fwd) < 1e-5) continue;
      const s = side === 'L' ? 1 : -1;
      rotateWorld(clavicle, q3.setFromAxisAngle(v2, up * s).multiply(q1.setFromAxisAngle(v3, -fwd * s)));
    }
  }

  /**
   * Tip the whole body about the pinned pelvis as the carriage asks. Each foot's
   * orientation and heading are kept from before, for `layFoot`. Returns whether it tipped.
   */
  private tiltBody(sit: Seat, k: number): boolean {
    if (!sit.carried) return false;
    for (const side of SIDES) {
      const foot = this.bone(SIDE_BONE[side].Foot);
      foot.getWorldQuaternion(footQ[side]);
      // Heading of the foot on the floor, from the ankle to the ball of the foot.
      this.bone(`Bip01_${side}_Toe0`).getWorldPosition(v2).sub(foot.getWorldPosition(v1));
      footH[side] = Math.atan2(v2.x, v2.z);
    }
    const t = sit.tilt;
    if (!t || (Math.abs(t.pitch) < 1e-5 && Math.abs(t.roll) < 1e-5)) { tiltQ.identity(); return false; }
    // Pitch about the body's side-to-side axis first, then roll about the heading.
    tiltQ.setFromAxisAngle(FORWARD, t.roll * k).multiply(q1.setFromAxisAngle(RIGHT, t.pitch * k));
    rotateWorld(this.bones[0]!, tiltQ);
    this.tipQ.copy(tiltQ);
    this.tipped = true;
    return true;
  }

  /** A foot flat on the floor along world heading `yaw`, rolled `edge` onto its inside edge. */
  private layFoot(foot: Bone, side: 'L' | 'R', yaw: number, edge: number, k: number): void {
    // From how it stood (flat), turned about the vertical to the blade's heading.
    q3.setFromAxisAngle(UP, angleTo(footH[side], yaw) * k).multiply(footQ[side]);
    if (Math.abs(edge) > 1e-4) {
      // The inside edge is toward the other foot: the left foot rolls to its right.
      v3.set(Math.sin(yaw), 0, Math.cos(yaw));
      q3.premultiply(q1.setFromAxisAngle(v3, edge * k * (side === 'L' ? 1 : -1)));
    }
    setWorldQuaternion(foot, q3);
  }

  private stride(dt: number, moving: boolean): [boolean, boolean] {
    // Choose the two gaits around the current speed, then play them foot-in-foot.
    this.gaitSpeed = damp(this.gaitSpeed, Math.max(this.speed, 0.3), 4, dt);
    const s = this.gaitSpeed;
    let hi = this.gaits.findIndex((g) => g.clip.speed >= s);
    if (hi < 0) hi = this.gaits.length - 1;
    const lo = Math.max(0, hi - 1);
    const a = this.gaits[lo];
    const b = this.gaits[hi];
    const k = lo === hi ? 0 : clamp((s - a.clip.speed) / (b.clip.speed - a.clip.speed), 0, 1);
    const natural = a.clip.speed * (1 - k) + b.clip.speed * k;
    const duration = a.clip.duration * (1 - k) + b.clip.duration * k;
    this.phase = mod(this.phase + (dt / duration) * clamp(this.speed / natural, moving ? 0.35 : 0, 1.35), 1);
    sample(a.clip, mod(a.start + this.phase * a.clip.duration, a.clip.duration), this.walkPose);
    if (k > 0) {
      sample(b.clip, mod(b.start + this.phase * b.clip.duration, b.clip.duration), this.scratch);
      blend(this.walkPose, this.scratch, k, this.walkPose);
    }
    const g = k > 0.5 ? b : a;
    const i = Math.floor(this.phase * CONTACT_SAMPLES) % CONTACT_SAMPLES;
    return [g.left[i] === 1, g.right[i] === 1];
  }

  /** Find when each foot is on the ground by posing this body through the clip. */
  private analyse(clip: Clip): Gait {
    const heights = { L: [] as number[], R: [] as number[] };
    const fore = { L: [] as number[], R: [] as number[] };
    const v = new Vector3();
    for (let i = 0; i < CONTACT_SAMPLES; i++) {
      sample(clip, (i / CONTACT_SAMPLES) * clip.duration, this.pose);
      this.write();
      this.object.updateMatrixWorld(true);
      for (const s of ['L', 'R'] as const) {
        this.bone(`Bip01_${s}_Toe0`).getWorldPosition(v);
        heights[s].push(v.y);
        fore[s].push(v.z);
      }
    }
    const contact = (s: 'L' | 'R'): Uint8Array => {
      const low = Math.min(...heights[s]);
      return Uint8Array.from(heights[s], (h, i) => {
        const next = fore[s][(i + 1) % CONTACT_SAMPLES];
        // On the ground means low and travelling backward under the body.
        return h < low + 0.022 && next < fore[s][i] + 0.002 ? 1 : 0;
      });
    };
    const l = contact('L');
    const r = contact('R');
    let start = 0;
    for (let i = 0; i < CONTACT_SAMPLES; i++) if (l[i] && !l[mod(i - 1, CONTACT_SAMPLES)] && l[(i + 3) % CONTACT_SAMPLES]) start = i;
    const shift = (c: Uint8Array): Uint8Array => c.map((_, i) => c[(i + start) % CONTACT_SAMPLES]);
    // Feet side by side with the left one bearing weight.
    let ready = 0;
    let closest = Infinity;
    for (let i = 0; i < CONTACT_SAMPLES; i++) {
      const gap = Math.abs(fore.L[i] - fore.R[i]);
      if (l[i] && !r[i] && gap < closest) { closest = gap; ready = i; }
    }
    return { clip, start: (start / CONTACT_SAMPLES) * clip.duration, left: shift(l), right: shift(r), ready: mod(ready - start, CONTACT_SAMPLES) / CONTACT_SAMPLES };
  }

  private write(): void {
    const { q, hip } = this.pose;
    for (let i = 0; i < this.bones.length; i++) {
      this.bones[i]?.quaternion.set(q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3]);
    }
    this.bones[0]!.position.set(hip[0], hip[1] * this.hipScale, hip[2]);
  }

  private bendBody(): void {
    if (Math.abs(this.lean) < 1e-3 && this.drop < 1e-3 && Math.abs(this.twist) < 1e-3 && Math.abs(this.shift) < 1e-3) return;
    this.forward(FORWARD);
    RIGHT.crossVectors(UP, FORWARD);
    const hips = this.bones[0]!;
    // Hips travel back as the chest comes forward, keeping weight over the feet.
    hips.position.y -= this.drop;
    // In a crouch the knees go forward and carry the weight, so the hips need not go back as far.
    hips.position.z -= Math.sin(this.lean) * 0.17 * (1 - 0.6 * clamp(this.drop / 0.6, 0, 1));
    // Weight onto the balls of the feet: the hips follow a long reach a few centimetres.
    hips.position.z += this.shift;
    hips.updateMatrixWorld(true);
    for (const [name, share, turn] of SPINE_SHARE) {
      q3.setFromAxisAngle(RIGHT, this.lean * share).premultiply(q1.setFromAxisAngle(UP, this.twist * turn));
      rotateWorld(this.bone(name), q3);
    }
  }

  /**
   * Shoulders slide forward on the ribs, and drop a little for something low, before the back
   * has to bend for a reach.
   */
  private reachShoulders(): void {
    this.forward(FORWARD);
    for (const side of SIDES) {
      const forward = this.protract[side];
      const down = this.depress[side];
      const amount = Math.hypot(forward, down);
      if (amount < 1e-4) continue;
      const clavicle = this.byName.get(SIDE_BONE[side].Clavicle);
      if (!clavicle) continue;
      clavicle.getWorldPosition(v1);
      this.bone(SIDE_BONE[side].UpperArm).getWorldPosition(v2);
      v2.sub(v1);
      const length = v2.length();
      // The way the shoulder goes: forward and down in the measured shares.
      shrugV.copy(FORWARD).multiplyScalar(forward).addScaledVector(UP, -down).normalize();
      v3.crossVectors(v2, shrugV);
      if (length < 0.02 || v3.lengthSq() < 1e-6) continue;
      rotateWorld(clavicle, q3.setFromAxisAngle(v3.normalize(), Math.min(amount / length, 1.0)));
    }
  }

  /** Slow rise and fall of the chest, a little quicker after hurrying. */
  private breathe(): void {
    const k = Math.sin(this.idleTime * Math.PI * 2 * 0.24) * (1 - this.moveBlend * 0.6);
    if (Math.abs(k) < 1e-3) return;
    this.forward(FORWARD);
    RIGHT.crossVectors(UP, FORWARD);
    rotateWorld(this.bone('Bip01_Spine2'), q3.setFromAxisAngle(RIGHT, -0.014 * k));
    for (const side of SIDES) {
      const clavicle = this.byName.get(SIDE_BONE[side].Clavicle);
      // Shoulders lift a touch on the in-breath.
      if (clavicle) rotateWorld(clavicle, q3.setFromAxisAngle(FORWARD, 0.012 * k * (side === 'L' ? -1 : 1)));
    }
  }

  /** Where the eyes wander when nothing in particular holds them. */
  private wander(dt: number): void {
    this.wanderIn -= dt;
    if (this.wanderIn > 0) return;
    const r = (n: number): number => { const x = Math.sin(n * 12.9898 + this.model.name.length * 78.233) * 43758.5453; return x - Math.floor(x); };
    const n = Math.floor(this.idleTime * 10);
    // Mostly ahead, now and then a glance aside or down.
    const aside = r(n) < 0.55 ? 0 : (r(n + 1) - 0.5) * 0.8;
    this.wanderYaw = aside;
    this.wanderPitch = (r(n + 2) - 0.35) * 0.16;
    this.wanderIn = 1.8 + r(n + 3) * 2.6;
  }

  private wanderIn = 1.5;
  private wanderYaw = 0;
  private wanderPitch = 0;

  private gaze(dt: number): void {
    let yaw = 0;
    let pitch = 0;
    this.wander(dt);
    if (!this.lookTarget && this.moveBlend < 0.5) {
      const calm = 1 - this.moveBlend * 2;
      yaw = this.wanderYaw * calm;
      pitch = this.wanderPitch * calm;
    }
    // Into a turn the head goes first, by about half of what is left to turn.
    const lead = this.lookTarget || this.sitBlend > 0.5 ? 0 : clamp(this.turnLead * 0.55, -0.6, 0.6) * smooth((Math.abs(this.turnLead) - 0.08) / 0.3);
    yaw += lead;
    if (this.lookTarget && this.lookStrength > 0) {
      this.headPosition(v1);
      v2.subVectors(this.lookTarget, v1);
      if (this.tipped) v2.applyQuaternion(q2.copy(this.tipQ).invert());
      const bodyYaw = this.yaw + this.twist;
      const raw = angleTo(bodyYaw, Math.atan2(v2.x, v2.z));
      // Past a comfortable angle people stop trying to look.
      const comfort = 1 - smooth((Math.abs(raw) - 1.5) / 0.7);
      yaw = clamp(raw, -1.05, 1.05) * comfort * this.lookStrength;
      // A body tipped on a carriage looks from where its head now points, and can lift its
      // chin further (a swimmer seeing ahead) than someone standing would.
      const [lo, hi] = this.tipped ? [-1.0, 0.75] : [-0.45, 0.62];
      pitch = clamp(-Math.atan2(v2.y, Math.hypot(v2.x, v2.z)) - this.lean * 0.55, lo, hi) * comfort * this.lookStrength;
    }
    const rate = this.lookTarget ? 5.5 : Math.abs(lead) > 0.05 ? 7 : 3.2;
    this.gazeYaw = damp(this.gazeYaw, yaw, rate, dt);
    this.gazePitch = damp(this.gazePitch, pitch, rate, dt);
    const head = this.headSet;
    if (head) {
      // The carriage holds the head itself: as it says, eased in with the carriage.
      this.gazeYaw += ((head.yaw ?? 0) - this.gazeYaw) * this.headK;
      this.gazePitch += (head.pitch - this.gazePitch) * this.headK;
      yaw = this.gazeYaw;
      pitch = this.gazePitch;
    }
    // The eyes get there first and settle back to centre as the head catches up.
    this.eyeYaw = damp(this.eyeYaw, clamp(yaw - this.gazeYaw, -0.38, 0.38), 22, dt);
    this.eyePitch = damp(this.eyePitch, clamp(pitch - this.gazePitch, -0.22, 0.22), 22, dt);
    this.turnLead = 0;
    if (Math.abs(this.gazeYaw) + Math.abs(this.gazePitch) < 1e-3 && Math.abs(this.eyeYaw) + Math.abs(this.eyePitch) < 1e-3) return;
    this.forward(FORWARD);
    RIGHT.crossVectors(UP, FORWARD);
    // On a carriage the head turns about the tipped body's own axes.
    const up = upV.copy(UP);
    if (this.tipped) { RIGHT.applyQuaternion(this.tipQ); up.applyQuaternion(this.tipQ); }
    for (const [name, share] of LOOK_SHARE) {
      const axis = v3.copy(RIGHT).applyAxisAngle(up, this.gazeYaw * share);
      q3.setFromAxisAngle(axis, this.gazePitch * share).multiply(q1.setFromAxisAngle(up, this.gazeYaw * share));
      rotateWorld(this.bone(name), q3);
      if (head && name === 'Bip01_Neck') {
        // The collarbones hang off the neck on this skeleton. A head the carriage holds far up or
        // down (a swimmer's breath) must not carry the shoulders with it, so they are turned back.
        q3.invert();
        for (const side of SIDES) {
          const clavicle = this.byName.get(SIDE_BONE[side].Clavicle);
          if (clavicle) rotateWorld(clavicle, q3);
        }
      }
    }
    if (head?.roll) {
      // Tipped toward a shoulder, about the way the face looks.
      v3.copy(FORWARD);
      if (this.tipped) v3.applyQuaternion(this.tipQ);
      rotateWorld(this.bone('Bip01_Head'), q3.setFromAxisAngle(v3, head.roll * this.headK));
    }
    if (Math.abs(this.eyeYaw) + Math.abs(this.eyePitch) < 1e-3) return;
    const axis = v3.copy(RIGHT).applyAxisAngle(up, this.gazeYaw + this.eyeYaw);
    q3.setFromAxisAngle(axis, this.eyePitch).multiply(q1.setFromAxisAngle(up, this.eyeYaw));
    for (const eye of this.eyes) rotateWorld(eye, q3);
  }

  /** While bending, a hand with nothing to do hangs from the shoulder, or in a squat rests on the knee. */
  private restArm(hand: Hand, arm: ArmTarget, side: 1 | -1): void {
    const free = 1 - arm.weight;
    if (this.lean < 0.01 || free < 0.01) return;
    this.forward(FORWARD);
    RIGHT.crossVectors(UP, FORWARD);
    const upper = this.bone(SIDE_BONE[hand.side].UpperArm);
    // The arm turned with the chest. Turn it back, so gravity holds it rather than the spine.
    rotateWorld(upper, q3.setFromAxisAngle(RIGHT, -this.lean * 1.02 * free));
    const rest = smooth((this.drop - 0.1) / 0.22) * free;
    if (rest < 0.01) return;
    const knee = this.bone(SIDE_BONE[hand.side].Calf).getWorldPosition(kneeV);
    const thigh = this.bone(SIDE_BONE[hand.side].Thigh).getWorldPosition(v2);
    const along = v3.subVectors(knee, thigh).normalize();
    // Just above the kneecap, on top of the thigh, fingers over the knee and a little inward.
    const up = upV.copy(UP).addScaledVector(along, -UP.dot(along)).normalize();
    const point = knee.addScaledVector(along, -0.07).addScaledVector(up, 0.075);
    const fingers = fingV.copy(along).addScaledVector(RIGHT, -0.35 * side).normalize();
    const palm = palmV.copy(up).negate();
    palm.addScaledVector(fingers, -palm.dot(fingers)).normalize();
    m2.makeBasis(crossV.crossVectors(fingers, palm), fingers, palm).setPosition(point);
    m2.multiply(hand.palmInverse).decompose(v1, q1, scl);
    const goal = hand.bone.getWorldPosition(goalP).lerp(v1, rest);
    const turn = hand.bone.getWorldQuaternion(goalQ).slerp(q1, rest);
    const pole = poleV.set(0, 0, 0).addScaledVector(UP, -0.35).addScaledVector(RIGHT, 0.8 * side).addScaledVector(FORWARD, -0.45).normalize();
    solveTwoBone(upper, this.bone(SIDE_BONE[hand.side].Forearm), hand.bone, goal, pole);
    setWorldQuaternion(hand.bone, turn);
  }

  /**
   * The palm where it was asked to be, tipped at the wrist toward the shoulder just as far as
   * the arm needs to get there (at most WRIST_FLEX). People drop the wrist to take something
   * low rather than fold the back; the palm stays on the thing, only the hand's angle changes.
   */
  flexPalm(hand: Hand, palm: Matrix4, out: Matrix4, most = WRIST_FLEX): Matrix4 {
    out.copy(palm);
    if (most <= 0) return out;
    flexP.setFromMatrixPosition(palm);
    flexU.setFromMatrixPosition(m2.multiplyMatrices(palm, hand.palmInverse)).sub(flexP);
    this.bone(SIDE_BONE[hand.side].UpperArm).getWorldPosition(flexS).sub(flexP);
    const r = flexU.length();
    const S = flexS.length();
    if (r < 1e-4 || S < 1e-3) return out;
    const L = this.armLength * 0.985;
    const phi = flexU.angleTo(flexS);
    const k = (S * S + r * r - L * L) / (2 * S * r);
    // Already within reach as it is.
    if (k <= Math.cos(phi)) return out;
    const turn = clamp(phi - Math.acos(clamp(k, -1, 1)), 0, most);
    flexU.cross(flexS);
    if (turn < 1e-4 || flexU.lengthSq() < 1e-10) return out;
    flexQ.setFromAxisAngle(flexU.normalize(), turn);
    palm.decompose(goalP, goalQ, scl);
    return out.compose(flexP, goalQ.premultiply(flexQ), ONE3);
  }

  /** Where the wrist of `hand` goes for a palm at `palm`, after tipping the hand. */
  wristFor(hand: Hand, palm: Matrix4, out: Vector3, most = WRIST_FLEX): Vector3 {
    return out.setFromMatrixPosition(m1.multiplyMatrices(this.flexPalm(hand, palm, flexM, most), hand.palmInverse));
  }

  private solveArm(hand: Hand, arm: ArmTarget, side: 1 | -1, fingers = true): void {
    if (arm.weight > 0.001) {
      const upper = this.bone(SIDE_BONE[hand.side].UpperArm);
      const fore = this.bone(SIDE_BONE[hand.side].Forearm);
      m1.multiplyMatrices(this.flexPalm(hand, arm.palm, flexM, arm.flex ?? WRIST_FLEX), hand.palmInverse).decompose(v1, q1, scl);
      hand.bone.getWorldPosition(v2);
      hand.bone.getWorldQuaternion(q2);
      const position = goalP.copy(v1.lerp(v2, 1 - arm.weight));
      const rotation = goalQ.copy(q1.slerp(q2, 1 - arm.weight));
      // Elbows hang down, slightly out and back.
      this.forward(FORWARD);
      RIGHT.crossVectors(UP, FORWARD);
      fore.getWorldPosition(v3).sub(upper.getWorldPosition(v2)).normalize();
      const pole = arm.pole ? poleV.copy(arm.pole).normalize() : poleV.set(0, 0, 0).addScaledVector(UP, -0.85).addScaledVector(RIGHT, 0.5 * side).addScaledVector(FORWARD, -0.35).normalize();
      pole.lerp(v3, 1 - arm.weight);
      solveTwoBone(upper, fore, hand.bone, position, pole);
      setWorldQuaternion(hand.bone, rotation);
    }
    // Idle hands rest softly curled rather than splayed as captured.
    if (fingers) hand.apply(Math.max(arm.fingerWeight, 0.6));
    if (arm.together && arm.weight > 0.001) this.closeFingers(hand, arm.together * arm.weight);
  }

  /** Bring the fingers side by side: each turned about the palm's face toward the middle finger's line. */
  private closeFingers(hand: Hand, amount: number): void {
    const pre = `Bip01_${hand.side}_Finger`;
    const mid = this.byName.get(`${pre}2`);
    const midTip = this.byName.get(`${pre}21`);
    if (!mid || !midTip) return;
    const normal = palmV.setFromMatrixColumn(hand.palmWorld(m2), 2).normalize();
    const want = fingV.subVectors(midTip.getWorldPosition(v1), mid.getWorldPosition(v2));
    want.addScaledVector(normal, -want.dot(normal)).normalize();
    for (const f of [1, 3, 4]) {
      const base = this.byName.get(`${pre}${f}`);
      const tip = this.byName.get(`${pre}${f}1`);
      if (!base || !tip) continue;
      const dir = crossV.subVectors(tip.getWorldPosition(v1), base.getWorldPosition(v2));
      dir.addScaledVector(normal, -dir.dot(normal)).normalize();
      const angle = Math.atan2(v3.crossVectors(dir, want).dot(normal), dir.dot(want));
      if (Math.abs(angle) > 1e-4) rotateWorld(base, q3.setFromAxisAngle(normal, angle * amount));
      // And level with it, so the hand is a flat blade rather than cupped toward the little finger.
      tip.getWorldPosition(v1).sub(base.getWorldPosition(v2)).normalize();
      midTip.getWorldPosition(v3).sub(mid.getWorldPosition(v2)).normalize();
      rotateWorld(base, q3.setFromUnitVectors(v1, v3).slerp(q1.identity(), 1 - amount));
    }
  }

  private blinkEyes(dt: number): void {
    this.blinkIn -= dt;
    if (this.blinkIn < 0) { this.blink = 1; this.blinkIn = 2.2 + ((this.idleTime * 7.3) % 3.1); }
    this.blink = Math.max(0, this.blink - dt / 0.17);
    if (this.lidTop.length === 0) return;
    const closed = Math.sin(this.blink * Math.PI);
    if (closed < 0.01) return;
    this.head.getWorldQuaternion(q2);
    this.forward(FORWARD);
    RIGHT.crossVectors(UP, FORWARD);
    for (const { bone } of this.lidTop) rotateWorld(bone, q3.setFromAxisAngle(RIGHT, closed * 0.5));
  }

  private mask: Float32Array | undefined;
  private upperBodyMask(): Float32Array {
    if (!this.mask) {
      this.mask = new Float32Array(this.bones.length);
      this.clips.bones.forEach((n, i) => {
        if (/Spine1|Spine2|Neck|Head|Clavicle|Arm|Forearm|Hand|Finger|Eye|Mouth|Lip|lip|Jaw|Cheek|brow/.test(n)) this.mask![i] = 1;
      });
    }
    return this.mask;
  }
}
