import { Bone, BoxGeometry, Frustum, Group, Matrix4, MeshBasicMaterial, PerspectiveCamera, Skeleton, SkinnedMesh, Sphere, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BODY_REACH, BoneSphere, boundsLike, followBone } from '../src/character/bounds';

/** A body as the converted ones are: in centimetres under a 0.01 scale, a pelvis bone in it. */
function body(): { root: Group; mesh: SkinnedMesh; pelvis: Bone } {
  const root = new Group();
  const inner = new Group();
  inner.scale.setScalar(0.01);
  root.add(inner);
  const pelvis = new Bone();
  pelvis.position.set(0, 95, 0);
  const mesh = new SkinnedMesh(new BoxGeometry(40, 170, 20), new MeshBasicMaterial());
  inner.add(pelvis, mesh);
  mesh.bind(new Skeleton([pelvis]));
  root.updateMatrixWorld(true);
  return { root, mesh, pelvis };
}

const seen = (camera: PerspectiveCamera, m: SkinnedMesh): boolean => {
  camera.updateMatrixWorld(true);
  const f = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  return f.intersectsObject(m);
};

describe('bounds that follow a body', () => {
  it('centre on the pelvis wherever the bones carry it, with a generous world radius', () => {
    const { root, mesh, pelvis } = body();
    followBone(mesh, pelvis);
    expect(mesh.frustumCulled).toBe(true);
    const s = new Sphere().copy(mesh.boundingSphere!).applyMatrix4(mesh.matrixWorld);
    expect(s.center.y).toBeCloseTo(0.95, 5);
    expect(s.radius).toBeCloseTo(BODY_REACH, 5);
    // A seat carries the body 6 m off its own origin (a swimmer): the bounds go with it.
    pelvis.position.set(600, 40, 0);
    root.updateMatrixWorld(true);
    const t = new Sphere().copy(mesh.boundingSphere!).applyMatrix4(mesh.matrixWorld);
    expect(t.center.x).toBeCloseTo(6, 5);
    // Culled behind the camera, kept in front of it.
    const camera = new PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.set(6, 1, 5);
    camera.lookAt(6, 1, 0);
    expect(seen(camera, mesh)).toBe(true);
    camera.lookAt(6, 1, 10);
    expect(seen(camera, mesh)).toBe(false);
    expect(mesh.boundingSphere!.clone()).not.toBeInstanceOf(BoneSphere);
  });

  it('gives a garment the same, and leaves it never culled where its body is not', () => {
    const a = body();
    followBone(a.mesh, a.pelvis);
    const coat = new SkinnedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    a.mesh.parent!.add(coat);
    boundsLike(coat, a.mesh, a.pelvis);
    expect(coat.boundingSphere).toBeInstanceOf(BoneSphere);
    const b = body();
    b.mesh.frustumCulled = false;
    const scarf = new SkinnedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    b.mesh.parent!.add(scarf);
    boundsLike(scarf, b.mesh, b.pelvis);
    expect(scarf.frustumCulled).toBe(false);
    expect(new Vector3().copy(a.mesh.boundingSphere!.center).length()).toBeGreaterThan(0);
  });
});
