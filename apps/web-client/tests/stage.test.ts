import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Object3D, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { batch } from '../src/render/batch';
import { pixelRatio } from '../src/render/pixels';
import { updateSeen } from '../src/render/seen';
import { SEE_THROUGH, SEE_THROUGH_GLSL, seeThroughFocus } from '../src/render/see-through';
import { CameraRig } from '../src/play/camera';
import { CollisionWorld } from '../src/world/collision';

describe('pixel budget', () => {
  it('draws at full sharpness when the window is small enough', () => {
    expect(pixelRatio('high', 800, 600, 2)).toBe(2);
    expect(pixelRatio('high', 1280, 720, 1)).toBe(1);
  });
  it('stays inside the budget on large and dense screens', () => {
    for (const [q, most] of [['low', 1.0], ['medium', 1.7], ['high', 2.6]] as const) {
      for (const [w, h] of [[1512, 900], [2560, 1440], [3840, 2160]]) {
        const r = pixelRatio(q, w, h, 2);
        expect(w * h * r * r).toBeLessThanOrEqual(most * 1e6 * 1.0001);
      }
    }
  });
  it('survives a window with no size', () => {
    expect(Number.isFinite(pixelRatio('medium', 0, 0, 2))).toBe(true);
  });
});

describe('matrices of what can be seen', () => {
  it('updates visible branches and leaves hidden ones to catch up when shown', () => {
    const root = new Object3D();
    const shown = new Object3D();
    const hidden = new Object3D();
    const child = new Object3D();
    root.add(shown, hidden);
    hidden.add(child);
    child.position.set(0, 1, 0);
    hidden.visible = false;
    root.position.set(5, 0, 0);
    shown.position.set(1, 0, 0);
    updateSeen(root, false);
    expect(shown.matrixWorld.elements[12]).toBeCloseTo(6);
    // Hidden: untouched for now, but marked.
    expect(child.matrixWorld.elements[12]).toBe(0);
    expect(hidden.matrixWorldNeedsUpdate).toBe(true);
    hidden.visible = true;
    updateSeen(root, false);
    expect(child.matrixWorld.elements[12]).toBeCloseTo(5);
    expect(child.matrixWorld.elements[13]).toBeCloseTo(1);
  });
});

describe('batching merged pieces', () => {
  it('joins pieces of one material into one batch, in place, keeping the rest', () => {
    const fixed = new Group();
    const stone = new MeshStandardMaterial();
    const brick = new MeshStandardMaterial();
    const piece = (name: string, m: MeshStandardMaterial, x: number): Mesh => {
      const g = new BoxGeometry(1, 1, 1).toNonIndexed();
      const mesh = new Mesh(g, m);
      mesh.name = name;
      mesh.position.x = x;
      return mesh;
    };
    const a = new Group();
    const b = new Group();
    a.add(piece('static_stone', stone, 0));
    b.add(piece('static_stone', stone, 10));
    b.add(piece('static_brick', brick, 20));
    b.add(piece('houses h-paint detail', brick, 30));
    fixed.add(a, b);
    expect(batch(fixed)).toBe(1);
    const made = fixed.children.find((o) => (o as { isBatchedMesh?: boolean }).isBatchedMesh) as Mesh;
    expect(made.material).toBe(stone);
    expect(a.children.length).toBe(0);
    // A lone piece and fine detail stay as they were.
    expect(b.children.map((o) => o.name)).toEqual(['static_brick', 'houses h-paint detail']);
    // Geometry moved into place: the second box's corner is near x = 10.
    made.geometry.computeBoundingBox();
    expect(made.geometry.boundingBox!.max.x).toBeCloseTo(10.5);
  });

  it('tells the leaves where the head is that they keep clear of, every frame the camera moves', () => {
    seeThroughFocus(1, 2, 3);
    expect(SEE_THROUGH.uSeeFocus.value.toArray()).toEqual([1, 2, 3]);
    const rig = new CameraRig(new PerspectiveCamera(), new CollisionWorld({ x0: -9, x1: 9, z0: -9, z1: 9 }));
    const at = new Vector3(2, 0, -1);
    rig.snap(at, 0, 0.2);
    rig.update(1 / 60, at, 0, 0, 0, 0, 0);
    expect(SEE_THROUGH.uSeeFocus.value.distanceTo(rig.focus)).toBe(0);
    for (const name of ['uniform vec3 uSeeFocus', 'float seeFade(', 'float seeDither(']) expect(SEE_THROUGH_GLSL).toContain(name);
  });
});
