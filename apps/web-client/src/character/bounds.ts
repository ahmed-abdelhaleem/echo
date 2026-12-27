import { Matrix4, Sphere, Vector3, type Object3D, type SkinnedMesh } from 'three';

/**
 * Bounds for a skinned body that go where the body is drawn. A body's bones can carry it far from
 * its own origin (a swimmer or a skater is held by a seat in world space, a passenger rides in a
 * car), so a sphere fixed in the mesh's space would cull people who are in the picture. This one
 * is centred on a bone (the pelvis) every time it is read, with a generous radius that holds the
 * whole body however it is posed: frustum culling can then leave out people behind the camera.
 *
 * The centre is read through a getter, so it costs nothing when nobody looks (one bone position
 * a mesh, per camera, when the renderer culls). It is where the world matrices put the bone: read
 * between moving a body and the next frame's matrices, it is where the body was drawn last.
 * `clone()` gives a plain, fixed sphere.
 */
export class BoneSphere extends Sphere {
  private readonly at = new Vector3();
  private readonly back = new Matrix4();

  constructor(private readonly mesh: Object3D, private readonly bone: Object3D, radius: number) {
    super(new Vector3(), radius);
    Object.defineProperty(this, 'center', {
      configurable: true,
      enumerable: true,
      // From the world matrices as they stand: the renderer asks after the frame's matrices are
      // made (render/seen.ts), once a mesh and a pass, and walking up to the scene from the bone
      // and from the mesh each time cost a fifth of a millisecond for twenty people.
      get: (): Vector3 => this.at.setFromMatrixPosition(this.bone.matrixWorld).applyMatrix4(this.back.copy(this.mesh.matrixWorld).invert()),
      set: () => { /* follows the bone; nothing to set */ },
    });
  }

  override clone(): this {
    return new Sphere(this.center.clone(), this.radius) as this;
  }
}

/** World radius, metres, that holds a grown body round its pelvis in any pose: arms up, lying, a leg out behind. */
export const BODY_REACH = 1.45;

/**
 * Let a skinned mesh be culled with bounds that follow `bone`. `reach` is in world metres, at the
 * scale the mesh has now (a child's smaller body scales it down with the body).
 */
export function followBone(mesh: SkinnedMesh, bone: Object3D, reach = BODY_REACH): void {
  mesh.updateWorldMatrix(true, false);
  const scale = mesh.matrixWorld.getMaxScaleOnAxis() || 1;
  mesh.boundingSphere = new BoneSphere(mesh, bone, reach / scale);
  mesh.frustumCulled = true;
}

/** Give `mesh` the same kind of bounds as `like` (a garment its body's), or keep it never culled. */
export function boundsLike(mesh: SkinnedMesh, like: SkinnedMesh, bone: Object3D | undefined): void {
  if (!(like.boundingSphere instanceof BoneSphere) || !like.frustumCulled || !bone) { mesh.frustumCulled = false; return; }
  followBone(mesh, bone);
}
