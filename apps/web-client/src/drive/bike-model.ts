import {
  AdditiveBlending, BoxGeometry, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, Group, Matrix4, Mesh,
  MeshStandardMaterial, Object3D, PlaneGeometry, Quaternion, ShaderMaterial, Shape, SphereGeometry, TorusGeometry, TubeGeometry, Vector3, type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BIKE_WHEELBASE } from './bike-physics';

/**
 * An old town bike: step-through frame, swept-back bars, a wicker basket on the front,
 * a rack, mudguards and a sprung leather saddle. Faces +Z with its wheels on y = 0; the
 * origin is midway between the axles. Left is +X, where its stand folds down.
 */
export interface BikeModel {
  object: Object3D;
  /** Crank angle, radians; the pedals stay level. */
  pedal(angle: number): void;
  /** Roll the wheels by a distance and turn the bars by an angle, positive right. */
  roll(distance: number, steer: number): void;
  /** Lean the whole bike, positive right side down. */
  lean(angle: number): void;
  /** Kickstand: 0 folded up, 1 down. */
  stand(amount: number): void;
  lights(on: boolean): void;
  /** Saddle top, bike space. */
  saddle: Vector3;
  /** Where each foot's ankle rests on its pedal now, world space. */
  pedalAt(side: 'L' | 'R', out: Vector3): Vector3;
  /** World palm frame for a hand on a grip. */
  grip(side: 'L' | 'R', out: Matrix4): Matrix4;
  toWorld(local: Vector3, out: Vector3): Vector3;
}

export const WHEEL_R = 0.34;
const AXLE = BIKE_WHEELBASE / 2;
const BB = new Vector3(0, 0.3, -0.1);
const CRANK = 0.17;
/** Steering axis through the front axle, tilted back like any bike's. */
const HEAD_LOW = new Vector3(0, 0.66, 0.38);
const AXIS = new Vector3(0, WHEEL_R, AXLE).sub(HEAD_LOW).negate().normalize();
const HEAD_TOP = HEAD_LOW.clone().addScaledVector(AXIS, 0.2);

const paintM = new MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.15, envMapIntensity: 1.1 });
const metalM = new MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.92, envMapIntensity: 1.3 });
const lampM = new MeshStandardMaterial({ color: 0xfff3d8, emissive: 0xfff0cc, emissiveIntensity: 0.05, roughness: 0.1 });
const rearM = new MeshStandardMaterial({ color: 0x5a0805, emissive: 0xff1a0e, emissiveIntensity: 0.2, roughness: 0.2 });
const spotM = new ShaderMaterial({
  transparent: true, depthWrite: false, blending: AdditiveBlending,
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
  fragmentShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      // A small oval of light a couple of metres ahead, soft all round, like a dynamo lamp's.
      vec2 d = ( vUv - vec2( 0.5, 0.5 ) ) * vec2( 2.4, 2.0 );
      float a = exp( - dot( d, d ) * 2.2 ) * smoothstep( 0.0, 0.3, vUv.y );
      gl_FragColor = vec4( vec3( 1.0, 0.92, 0.78 ) * a * 0.07, 1.0 );
    }`,
});

const GREEN = 0x26402f;
const CREAM = 0xd8ccb0;
const LEATHER = 0x5b3a22;
const WICKER = 0x9c7646;
const STEEL = 0xc8ccd0;
const RUBBER = 0x161618;

const m4 = new Matrix4();
const q = new Quaternion();
const up = new Vector3(0, 1, 0);
const v1 = new Vector3();
const one = new Vector3(1, 1, 1);

/** Pieces in vertex colours, merged into one mesh per material. */
class Parts {
  private readonly list: BufferGeometry[] = [];
  add(g: BufferGeometry, colour: number, at?: Vector3, rot?: Quaternion): this {
    const s = g.index ? g.toNonIndexed() : g;
    for (const n of Object.keys(s.attributes)) if (n !== 'position' && n !== 'normal') s.deleteAttribute(n);
    if (at || rot) s.applyMatrix4(m4.compose(at ?? v1.set(0, 0, 0), rot ?? q.identity(), one));
    const c = new Color(colour);
    const n = s.attributes.position.count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    s.setAttribute('color', new Float32BufferAttribute(a, 3));
    this.list.push(s);
    return this;
  }
  /** A straight tube between two points. */
  rod(a: Vector3, b: Vector3, r: number, colour: number, sides = 7): this {
    const d = v1.subVectors(b, a);
    const g = new CylinderGeometry(r, r, d.length(), sides, 1, true);
    const rot = new Quaternion().setFromUnitVectors(up, d.clone().normalize());
    return this.add(g, colour, a.clone().add(b).multiplyScalar(0.5), rot);
  }
  /** A curved tube through points. */
  bend(points: Vector3[], r: number, colour: number, segments = 18): this {
    return this.add(new TubeGeometry(new CatmullRomCurve3(points), segments, r, 7, false), colour);
  }
  box(w: number, h: number, d: number, at: Vector3, colour: number, rot?: Quaternion): this {
    return this.add(new BoxGeometry(w, h, d), colour, at, rot);
  }
  get empty(): boolean { return this.list.length === 0; }
  mesh(m: Material, shadow = true): Mesh {
    const mesh = new Mesh(mergeGeometries(this.list)!, m);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    return mesh;
  }
}

const P = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);
const aboutX = (a: number): Quaternion => new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), a);
const aboutZ = (a: number): Quaternion => new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), a);

/** Tyre, rim, spokes and hub, turning about X. Shared by both wheels. */
let wheelParts: [BufferGeometry, BufferGeometry] | null = null;
function wheel(): [BufferGeometry, BufferGeometry] {
  if (wheelParts) return wheelParts;
  const dark = new Parts();
  const metal = new Parts();
  const side = aboutZ(Math.PI / 2);
  dark.add(new TorusGeometry(WHEEL_R - 0.019, 0.019, 8, 36).rotateY(Math.PI / 2), RUBBER);
  metal.add(new TorusGeometry(WHEEL_R - 0.042, 0.008, 4, 36).rotateY(Math.PI / 2), STEEL);
  metal.add(new CylinderGeometry(0.022, 0.022, 0.09, 10), STEEL, undefined, side);
  // Spokes laced from each hub flange to the rim.
  for (let k = 0; k < 28; k++) {
    const a = (k / 28) * Math.PI * 2;
    const flange = k % 2 ? 0.035 : -0.035;
    const rim = P(0, Math.cos(a) * (WHEEL_R - 0.045), Math.sin(a) * (WHEEL_R - 0.045));
    const hub = P(flange, Math.cos(a + 0.5) * 0.022, Math.sin(a + 0.5) * 0.022);
    metal.rod(hub, rim, 0.0012, 0x9da2a6, 3);
  }
  const d = mergeGeometries([dark.mesh(paintM).geometry])!;
  const m = mergeGeometries([metal.mesh(metalM).geometry])!;
  wheelParts = [d, m];
  return wheelParts;
}

export function bikeModel(): BikeModel {
  const object = new Group();
  object.name = 'bicycle';
  const frame = new Group();
  object.add(frame);
  const paint = new Parts();
  const metal = new Parts();

  // The frame: two curved tubes from the head down to the bottom bracket, step-through.
  const seatTop = P(0, 0.84, -0.32);
  const rear = P(0, WHEEL_R, -AXLE);
  paint.bend([HEAD_TOP.clone().addScaledVector(AXIS, -0.03), P(0, 0.7, 0.18), P(0, 0.42, -0.02), BB.clone().add(P(0, 0.02, 0.02))], 0.019, GREEN);
  paint.bend([HEAD_LOW.clone().addScaledVector(AXIS, 0.03), P(0, 0.52, 0.26), P(0, 0.33, 0.06), BB.clone()], 0.017, GREEN);
  paint.rod(BB, seatTop, 0.019, GREEN);
  paint.rod(HEAD_LOW, HEAD_TOP, 0.024, GREEN);
  for (const x of [-0.055, 0.055]) {
    paint.rod(P(x * 0.6, BB.y, BB.z), P(x, rear.y, rear.z), 0.011, GREEN);
    paint.rod(P(x * 0.4, seatTop.y - 0.02, seatTop.z), P(x, rear.y, rear.z), 0.01, GREEN);
  }
  // Seat post and a sprung leather saddle.
  const saddle = P(0, 0.97, -0.36);
  metal.rod(seatTop, P(0, 0.9, -0.345), 0.012, STEEL);
  const top = new Shape().moveTo(0, -0.12).bezierCurveTo(0.11, -0.12, 0.1, 0.02, 0.03, 0.08).lineTo(0.022, 0.16).lineTo(-0.022, 0.16).lineTo(-0.03, 0.08).bezierCurveTo(-0.1, 0.02, -0.11, -0.12, 0, -0.12);
  paint.add(new ExtrudeGeometry(top, { depth: 0.035, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 6 }).rotateX(Math.PI / 2).translate(0, 0.035, 0), LEATHER, P(0, saddle.y - 0.02, saddle.z - 0.01));
  for (const x of [-0.05, 0.05]) metal.add(new CylinderGeometry(0.014, 0.014, 0.05, 8), 0x2a2a2a, P(x, saddle.y - 0.065, saddle.z - 0.08));
  // Mudguards and the rack over the back wheel; a cream chain guard on the right.
  const guard = (z: number, from: number, len: number): void => {
    paint.add(new CylinderGeometry(WHEEL_R + 0.035, WHEEL_R + 0.035, 0.05, 24, 1, true, from, len), CREAM, P(0, WHEEL_R, z), aboutZ(Math.PI / 2));
  };
  guard(-AXLE, Math.PI * 0.95, Math.PI * 1.15);
  for (const x of [-0.13, 0.13]) {
    metal.rod(P(x, 0.8, -0.3), P(x, 0.8, -0.84), 0.007, STEEL);
    metal.rod(P(x, 0.8, -0.8), P(x * 0.5, WHEEL_R, -AXLE), 0.006, STEEL);
  }
  for (const z of [-0.36, -0.52, -0.68, -0.83]) metal.rod(P(-0.13, 0.8, z), P(0.13, 0.8, z), 0.006, STEEL);
  paint.box(0.012, 0.1, 0.46, P(-0.085, 0.33, -0.33), GREEN, aboutX(0.06));
  paint.box(0.03, 0.012, 0.46, P(-0.072, 0.385, -0.33), GREEN, aboutX(0.06));
  metal.add(new TorusGeometry(0.095, 0.007, 4, 24).rotateY(Math.PI / 2), 0x8f9397, P(-0.06, BB.y, BB.z));
  // The stand, the dynamo and a bit of rust where the paint chipped.
  metal.add(new CylinderGeometry(0.014, 0.016, 0.06, 8), 0x8a8a85, P(0.045, 0.7, -0.44), aboutX(0.4));
  paint.box(0.006, 0.02, 0.03, P(0.024, 0.55, 0.22), 0x6b4a30);
  paint.box(0.03, 0.012, 0.02, P(0, 0.4, -0.05), 0x6b4a30);
  const rearLamp = new Parts().box(0.07, 0.04, 0.02, P(0, 0.74, -0.87), 0xffffff);
  frame.add(paint.mesh(paintM), metal.mesh(metalM), rearLamp.mesh(rearM, false));

  // The steering: fork, bars swept back to the rider, bell, lamp and basket turn together.
  const steerer = new Group();
  steerer.position.copy(HEAD_LOW);
  steerer.quaternion.setFromUnitVectors(up, AXIS);
  frame.add(steerer);
  const turn = new Group();
  steerer.add(turn);
  const toSteer = new Matrix4().compose(HEAD_LOW, steerer.quaternion, one).invert();
  const sp = new Parts();
  const sm = new Parts();
  const front = P(0, WHEEL_R, AXLE);
  for (const x of [-0.05, 0.05]) sp.bend([HEAD_LOW.clone().add(P(x * 0.7, -0.03, 0)), HEAD_LOW.clone().lerp(front, 0.5).add(P(x, 0, -0.005)), front.clone().add(P(x, 0, 0.02))], 0.011, GREEN, 8);
  sp.add(new CylinderGeometry(WHEEL_R + 0.035, WHEEL_R + 0.035, 0.05, 20, 1, true, Math.PI * 1.75, Math.PI * 0.95), CREAM, front, aboutZ(Math.PI / 2));
  const stem = HEAD_TOP.clone().addScaledVector(AXIS, 0.19);
  sm.rod(HEAD_TOP, stem, 0.013, STEEL);
  for (const s of [-1, 1]) sm.bend([stem.clone().add(P(0, 0, 0.02)), P(s * 0.12, stem.y + 0.03, stem.z - 0.02), P(s * 0.24, stem.y + 0.04, stem.z - 0.19), P(s * 0.28, stem.y + 0.04, stem.z - 0.28)], 0.011, STEEL, 12);
  const grips = { L: P(0.265, stem.y + 0.04, stem.z - 0.25), R: P(-0.265, stem.y + 0.04, stem.z - 0.25) };
  for (const g of [grips.L, grips.R]) sp.add(new CylinderGeometry(0.017, 0.017, 0.11, 10), LEATHER, g.clone().add(P(Math.sign(g.x) * 0.02, 0, -0.012)), new Quaternion().setFromUnitVectors(up, P(1, 0, -0.25).normalize()));
  sm.add(new SphereGeometry(0.026, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), STEEL, P(0.17, stem.y + 0.07, stem.z - 0.06));
  // Wicker basket on a carrier over the front wheel: woven bands, a rim, a slightly wider top.
  const bk = P(0, 0.86, 0.6);
  sp.box(0.3, 0.014, 0.22, bk.clone().add(P(0, -0.085, 0)), WICKER);
  for (let k = 0; k < 6; k++) {
    const grow = 1 + k * 0.012;
    const y = -0.07 + k * 0.03;
    const c = k % 2 ? 0x8a6438 : WICKER;
    for (const z of [0.11, -0.11]) sp.box(0.3 * grow, 0.026, 0.012, bk.clone().add(P(0, y, z * grow)), c);
    for (const x of [0.15, -0.15]) sp.box(0.012, 0.026, 0.22 * grow, bk.clone().add(P(x * grow, y, 0)), c);
  }
  sp.add(new TorusGeometry(1, 0.06, 4, 4).rotateZ(Math.PI / 4).scale(0.16 * Math.SQRT2, 0.118 * Math.SQRT2, 0.15).rotateX(Math.PI / 2), 0x6f4f2c, bk.clone().add(P(0, 0.11, 0)));
  // The carrier it sits on, bolted to the fork crown and stayed to the axle.
  sm.rod(bk.clone().add(P(0, -0.11, -0.13)), HEAD_LOW.clone().add(P(0, -0.02, 0.02)), 0.007, STEEL);
  for (const x of [-0.1, 0.1]) sm.rod(bk.clone().add(P(x, -0.11, 0.12)), front.clone().add(P(Math.sign(x) * 0.055, 0, 0)), 0.006, STEEL);
  for (const [w, d, x, z] of [[0.36, 0.014, 0, 0.135], [0.36, 0.014, 0, -0.135], [0.014, 0.27, 0.18, 0], [0.014, 0.27, -0.18, 0]] as const) {
    for (let k = 0; k < 4; k++) sp.box(w + 0.01, 0.045, d + 0.004, bk.clone().add(P(x, -0.07 + k * 0.05, z)), k % 2 ? 0x87623a : WICKER);
  }
  sm.add(new CylinderGeometry(0.04, 0.032, 0.07, 12), STEEL, P(0, 0.72, 0.62), aboutX(Math.PI / 2));
  const lens = new Parts().add(new CylinderGeometry(0.034, 0.034, 0.01, 12), 0xffffff, P(0, 0.72, 0.656), aboutX(Math.PI / 2));
  for (const [parts, mat] of [[sp, paintM], [sm, metalM], [lens, lampM]] as [Parts, Material][]) {
    const m = parts.mesh(mat, mat !== lampM);
    m.geometry.applyMatrix4(toSteer);
    turn.add(m);
  }

  // Wheels: the front one rides inside the turning fork.
  const [wd, wm] = wheel();
  const spin = (parent: Object3D, at: Vector3): Group => {
    const g = new Group();
    g.position.copy(at);
    g.add(new Mesh(wd, paintM), new Mesh(wm, metalM));
    g.children.forEach((c) => { c.castShadow = true; c.receiveShadow = true; });
    parent.add(g);
    return g;
  };
  const rearWheel = spin(frame, rear);
  const frontWheel = spin(turn, front.clone().applyMatrix4(toSteer));

  // Cranks, and pedals that stay level as the cranks go round.
  const crank = new Group();
  crank.position.copy(BB);
  frame.add(crank);
  const cp = new Parts();
  for (const s of [-1, 1]) cp.box(0.012, CRANK + 0.03, 0.025, P(s * 0.085, s * (CRANK / 2), 0), 0x9a9ea2);
  crank.add(cp.mesh(metalM));
  const pedals: Mesh[] = [];
  const pg = new BoxGeometry(0.09, 0.022, 0.06);
  pg.setAttribute('color', new Float32BufferAttribute(new Float32Array(pg.attributes.position.count * 3).fill(0.08), 3));
  for (const s of [-1, 1]) {
    const p = new Mesh(pg, paintM);
    p.castShadow = true;
    p.position.set(s * 0.14, s * CRANK, 0);
    crank.add(p);
    pedals.push(p);
  }
  const standPivot = new Group();
  standPivot.position.set(0.05, BB.y - 0.02, -0.2);
  const leg = new Mesh(new CylinderGeometry(0.009, 0.012, 0.31, 6).translate(0, -0.155, 0), metalM);
  leg.geometry.setAttribute('color', new Float32BufferAttribute(new Float32Array(leg.geometry.attributes.position.count * 3).fill(0.55), 3));
  leg.castShadow = true;
  standPivot.add(leg);
  frame.add(standPivot);

  const spot = new Mesh(new PlaneGeometry(2, 4.4).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0.03, 3.2), spotM);
  spot.visible = false;
  spot.renderOrder = -1;
  object.add(spot);

  // Palm down on each grip, fingers forward and round it, wrist turned in a little; kept in the bars' own space.
  const palm = (side: 'L' | 'R'): Matrix4 => {
    const gz = P(side === 'L' ? -0.3 : 0.3, -1, 0.1).normalize();
    const gx = new Vector3().crossVectors(P(0, -0.25, 1).normalize(), gz).normalize();
    const gy = new Vector3().crossVectors(gz, gx);
    return new Matrix4().makeBasis(gx, gy, gz).setPosition(grips[side].clone().addScaledVector(gz, -0.028)).premultiply(toSteer);
  };
  const palms = { L: palm('L'), R: palm('R') };
  return {
    object,
    saddle,
    pedal(angle) {
      crank.rotation.x = angle;
      for (const p of pedals) p.rotation.x = -angle;
    },
    roll(distance, steer) {
      rearWheel.rotation.x += distance / WHEEL_R;
      frontWheel.rotation.x += distance / WHEEL_R;
      turn.rotation.y = -steer;
    },
    lean(angle) { frame.rotation.z = angle; },
    stand(amount) {
      // Folded back along the chain stay, or swung down and out to the ground.
      standPivot.rotation.set(-1.45 * (1 - amount) - 0.25 * amount, 0, -0.28 * amount);
      standPivot.visible = true;
    },
    lights(on) {
      lampM.emissiveIntensity = on ? 7 : 0.05;
      rearM.emissiveIntensity = on ? 3 : 0.2;
      spot.visible = on;
    },
    pedalAt(side, out) {
      const p = pedals[side === 'R' ? 0 : 1];
      p.updateWorldMatrix(true, false);
      // The ankle sits above the pedal, the ball of the foot on it.
      return out.set(0, 0.075, -0.07).applyMatrix4(p.matrixWorld);
    },
    grip(side, out) {
      turn.updateWorldMatrix(true, false);
      return out.multiplyMatrices(turn.matrixWorld, palms[side]);
    },
    toWorld(local, out) {
      frame.updateWorldMatrix(true, false);
      return out.copy(local).applyMatrix4(frame.matrixWorld);
    },
  };
}
