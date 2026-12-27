import { CapsuleGeometry, InstancedMesh, Matrix4, MeshBasicMaterial, Quaternion, Vector3, type Object3D } from 'three';
import { SHADOW_LAYER } from './street-set';

/** Bone to bone, with a radius: the limbs and trunk a lamp's shadow is drawn from. */
const SEGMENTS: [string, string, number][] = [
  ['Bip01_Pelvis', 'Bip01_Spine2', 0.15],
  ['Bip01_Spine2', 'Bip01_Neck', 0.16],
  ['Bip01_Neck', 'Bip01_Head', 0.06],
  ['Bip01_L_Thigh', 'Bip01_L_Calf', 0.085],
  ['Bip01_R_Thigh', 'Bip01_R_Calf', 0.085],
  ['Bip01_L_Calf', 'Bip01_L_Foot', 0.06],
  ['Bip01_R_Calf', 'Bip01_R_Foot', 0.06],
  ['Bip01_L_Foot', 'Bip01_L_Toe0', 0.05],
  ['Bip01_R_Foot', 'Bip01_R_Toe0', 0.05],
  ['Bip01_L_UpperArm', 'Bip01_L_Forearm', 0.055],
  ['Bip01_R_UpperArm', 'Bip01_R_Forearm', 0.055],
  ['Bip01_L_Forearm', 'Bip01_L_Hand', 0.045],
  ['Bip01_R_Forearm', 'Bip01_R_Hand', 0.045],
  ['Bip01_L_Hand', 'Bip01_L_Finger2', 0.04],
  ['Bip01_R_Hand', 'Bip01_R_Finger2', 0.04],
];

const up = new Vector3(0, 1, 0);
const a = new Vector3();
const b = new Vector3();
const d = new Vector3();
const q = new Quaternion();
const s = new Vector3();
const m = new Matrix4();
const hidden = new Matrix4().makeScale(0, 0, 0);

/**
 * Shadow stand-ins for people: a capsule per limb, all drawn in one call per lamp. Skinned
 * bodies cost a couple of dozen draws each in every shadow map, and the lamps redraw
 * whenever somebody walks under them, so the bodies themselves throw no lamp shadow.
 */
export class BodyShadows {
  readonly mesh: InstancedMesh;
  private readonly bodies: { root: Object3D; bones: [Object3D, Object3D, number][]; head?: Object3D }[] = [];

  constructor(roots: Object3D[]) {
    for (const root of roots) {
      const byName = new Map<string, Object3D>();
      root.traverse((o) => {
        if (o.name.startsWith('Bip01')) byName.set(o.name, o);
        if ((o as { isMesh?: boolean }).isMesh) o.castShadow = false;
      });
      const bones: [Object3D, Object3D, number][] = [];
      for (const [p, c, r] of SEGMENTS) {
        const from = byName.get(p);
        const to = byName.get(c);
        if (from && to) bones.push([from, to, r]);
      }
      this.bodies.push({ root, bones, head: byName.get('Bip01_Head') });
    }
    const count = this.bodies.reduce((n, x) => n + x.bones.length + 1, 0);
    // A unit capsule, 3 tall with its caps; scaled per limb below.
    this.mesh = new InstancedMesh(new CapsuleGeometry(1, 1, 3, 8), new MeshBasicMaterial(), count);
    this.mesh.layers.set(SHADOW_LAYER);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
  }

  update(): void {
    let i = 0;
    for (const { root, bones, head } of this.bodies) {
      const shown = root.visible && root.parent !== null;
      for (const [from, to, r] of bones) {
        if (!shown) { this.mesh.setMatrixAt(i++, hidden); continue; }
        from.getWorldPosition(a);
        to.getWorldPosition(b);
        d.subVectors(b, a);
        const len = d.length();
        q.setFromUnitVectors(up, len > 1e-5 ? d.divideScalar(len) : up);
        m.compose(a.add(b).multiplyScalar(0.5), q, s.set(r, (len + r * 2) / 3, r));
        this.mesh.setMatrixAt(i++, m);
      }
      // The head, a ball over the neck.
      if (!shown || !head) { this.mesh.setMatrixAt(i++, hidden); continue; }
      head.getWorldPosition(a).y += 0.09;
      m.compose(a, q.identity(), s.set(0.1, 0.26 / 3, 0.1));
      this.mesh.setMatrixAt(i++, m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
