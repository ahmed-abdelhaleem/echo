import {
  BoxGeometry, DataTexture, DirectionalLight, Group, InstancedMesh, Mesh, MeshStandardMaterial, Scene, ShaderMaterial, Texture, WebGLRenderTarget,
} from 'three';
import { describe, expect, it } from 'vitest';
import { batch } from '../src/render/batch';
import { disposeLoaded, Owned, sweep, undo } from '../src/open/dispose';
import type { Place } from '../src/places/place';
import type { Stage } from '../src/render/stage';

/** Counts `dispose` events, which is how three frees GPU memory. */
function watch<T extends { addEventListener(type: 'dispose', fn: () => void): void }>(x: T, log: string[], name: string): T {
  x.addEventListener('dispose', () => log.push(name));
  return x;
}

describe('Owned: what a place registers to be freed with it', () => {
  it('frees everything once, last made first, and hands back what it was given', () => {
    const log: string[] = [];
    const own = new Owned();
    const a = { dispose: () => log.push('a') };
    expect(own.add(a)).toBe(a);
    own.add({ dispose: () => log.push('b') });
    own.add(undo(() => log.push('c')));
    expect(own.size).toBe(3);
    own.dispose();
    expect(log).toEqual(['c', 'b', 'a']);
    own.dispose();
    expect(log).toHaveLength(3);
    expect(own.size).toBe(0);
  });

  it('frees a late arrival at once, so a build that finishes after its place was dropped cannot leak', () => {
    const log: string[] = [];
    const own = new Owned();
    own.dispose();
    own.add({ dispose: () => log.push('late') });
    expect(log).toEqual(['late']);
    expect(own.size).toBe(0);
  });

  it('goes on freeing after one thing fails, then reports the failure', () => {
    const log: string[] = [];
    const own = new Owned();
    own.add({ dispose: () => log.push('first') });
    own.add({ dispose: () => { throw new Error('stuck'); } });
    own.add({ dispose: () => log.push('last') });
    expect(() => own.dispose()).toThrow('stuck');
    expect(log).toEqual(['last', 'first']);
  });
});

describe('sweep: freeing a scene but not what the caches keep', () => {
  it('frees private geometry, materials and textures once each and leaves what Kit owns', () => {
    const log: string[] = [];
    const kitTexture = watch(new Texture(), log, 'kit texture');
    const kitMaterial = watch(new MeshStandardMaterial({ map: kitTexture }), log, 'kit material');
    const kitGeometry = watch(new BoxGeometry(), log, 'kit geometry');
    const owned = new WeakSet<object>([kitTexture, kitMaterial, kitGeometry]);
    // A private clone of a cached material shares its picture: the clone goes, the picture stays.
    const clone = watch(kitMaterial.clone(), log, 'clone');
    const ownTexture = watch(new Texture(), log, 'own texture');
    const ownMaterial = watch(new MeshStandardMaterial({ map: ownTexture, normalMap: kitTexture }), log, 'own material');
    const ownGeometry = watch(new BoxGeometry(), log, 'own geometry');
    const scene = new Scene();
    const group = new Group();
    scene.add(group);
    group.add(new Mesh(kitGeometry, kitMaterial), new Mesh(kitGeometry, clone), new Mesh(ownGeometry, ownMaterial), new Mesh(ownGeometry, [ownMaterial, clone]));
    const count = sweep(scene, (x) => owned.has(x));
    expect(log.sort()).toEqual(['clone', 'own geometry', 'own material', 'own texture']);
    expect(count).toEqual({ geometries: 1, materials: 2, textures: 1, others: 0 });
  });

  it('frees textures held only by a shader uniform, the background, shadow maps, instance buffers and batches', () => {
    const log: string[] = [];
    const scene = new Scene();
    const data = watch(new DataTexture(new Uint8Array(4), 1, 1), log, 'uniform texture');
    const shader = watch(new ShaderMaterial({ uniforms: { uMap: { value: data }, uNumber: { value: 2 }, uNothing: { value: null } } }), log, 'shader');
    scene.add(new Mesh(watch(new BoxGeometry(), log, 'box'), shader));
    scene.background = watch(new Texture(), log, 'background');
    // A render target's texture is left alone: disposing it would not free the target, whose owner must.
    const target = new WebGLRenderTarget(4, 4);
    watch(target.texture, log, 'target texture');
    scene.add(new Mesh(watch(new BoxGeometry(), log, 'box2'), watch(new MeshStandardMaterial({ map: target.texture }), log, 'target user')));
    const sun = new DirectionalLight();
    sun.castShadow = true;
    let shadow = 0;
    sun.shadow.dispose = () => { shadow++; };
    scene.add(sun);
    const many = watch(new InstancedMesh(watch(new BoxGeometry(), log, 'instanced geometry'), watch(new MeshStandardMaterial(), log, 'instanced material'), 3), log, 'instances');
    scene.add(many);
    const fixed = new Group();
    const shared = watch(new MeshStandardMaterial({ name: 'wall' }), log, 'batched material');
    for (let i = 0; i < 3; i++) { const m = new Mesh(new BoxGeometry().toNonIndexed(), shared); m.name = 'static_wall'; m.position.x = i * 2; fixed.add(m); }
    scene.add(fixed);
    expect(batch(fixed)).toBe(1);
    const batched = fixed.children[0] as unknown as { geometry: BoxGeometry; dispose(): void };
    watch(batched.geometry, log, 'batch geometry');
    const count = sweep(scene, () => false);
    expect(log.sort()).toEqual(['background', 'batch geometry', 'batched material', 'box', 'box2', 'instanced geometry', 'instanced material', 'instances', 'shader', 'target user', 'uniform texture'].sort());
    expect(shadow).toBe(1);
    expect(count.others).toBe(3);
    // A swept batch has given up its textures; three would throw if it were drawn or freed again.
    expect((batched as unknown as { _matricesTexture: unknown })._matricesTexture).toBeNull();
  });
});

describe('disposeLoaded', () => {
  const fakeStage = (shown: Scene): { stage: Stage; log: string[] } => {
    const log: string[] = [];
    const stage = { scene: shown, disposeSky: (s: Scene) => { log.push('sky'); s.environment = null; }, renderer: { renderLists: { dispose: () => log.push('lists') } } } as unknown as Stage;
    return { stage, log };
  };

  it("runs the moments' and the place's own undoing, then the sweep, and marks the scene dead", () => {
    const scene = new Scene();
    const { stage, log } = fakeStage(new Scene());
    const geometry = new BoxGeometry();
    geometry.addEventListener('dispose', () => log.push('geometry'));
    scene.add(new Mesh(geometry, new MeshStandardMaterial()));
    const place = { id: 'siwa', scene, open: { dispose: () => log.push('place') } } as unknown as Place;
    const moments = [{ moment: { dispose: () => log.push('moment') } }, { moment: {} }] as never;
    const count = disposeLoaded({ place, moments }, stage, () => false);
    expect(log).toEqual(['moment', 'place', 'sky', 'geometry', 'lists']);
    expect(count.geometries).toBe(1);
    expect(scene.userData.dead).toBe(true);
  });

  it('refuses a scene that is still on screen', () => {
    const scene = new Scene();
    const { stage } = fakeStage(scene);
    expect(() => disposeLoaded({ place: { id: 'siwa', scene } as unknown as Place }, stage, () => false)).toThrow(/still being drawn/);
    expect(scene.userData.dead).toBeUndefined();
  });

  it('still frees the scene when a moment fails to let go, and then says so', () => {
    const scene = new Scene();
    const { stage, log } = fakeStage(new Scene());
    const place = { id: 'siwa', scene, open: { dispose: () => log.push('place') } } as unknown as Place;
    const moments = [{ moment: { dispose: () => { throw new Error('overlay'); } } }] as never;
    expect(() => disposeLoaded({ place, moments }, stage, () => false)).toThrow('overlay');
    expect(log).toEqual(['place', 'sky', 'lists']);
    expect(scene.userData.dead).toBe(true);
  });
});
