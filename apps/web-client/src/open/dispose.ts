import type { BufferGeometry, Material, Object3D, Scene, Skeleton, Texture } from 'three';
import type { Place } from '../places/place';
import type { Moment } from '../play/moment';
import type { Stage } from '../render/stage';

/**
 * What a place made that the scene sweep cannot find by walking the scene: render targets,
 * data textures held only by a uniform, listeners, DOM nodes, sounds, entries in a registry.
 */
export interface Disposables {
  /** Remember something to free with the place. Returns it, so it reads as `const t = own.add(new …)`. */
  add<T extends { dispose(): void }>(x: T): T;
  /** Frees everything, last made first. Safe to call again. */
  dispose(): void;
}

/** A place's own list. Anything added after it was emptied is freed at once, so a late arrival cannot leak. */
export class Owned implements Disposables {
  private readonly list: { dispose(): void }[] = [];
  private done = false;

  add<T extends { dispose(): void }>(x: T): T {
    if (this.done) x.dispose(); else this.list.push(x);
    return x;
  }

  /** How many things are held, for tests and the memory check. */
  get size(): number { return this.list.length; }

  /** Everything held, oldest first: the memory check adds up textures and render targets from it. */
  get items(): readonly { dispose(): void }[] { return this.list; }

  dispose(): void {
    this.done = true;
    let failed: unknown;
    // One thing failing to let go must not keep the rest alive.
    while (this.list.length) {
      try { this.list.pop()!.dispose(); } catch (e) { failed ??= e; }
    }
    if (failed) throw failed;
  }
}

/** Something to undo with the place that has no `dispose` of its own: `own.add(undo(() => removeEventListener(…)))`. */
export const undo = (fn: () => void): { dispose(): void } => ({ dispose: fn });

type Swept = { geometries: number; materials: number; textures: number; others: number };

const isTexture = (v: unknown): v is Texture => !!v && (v as Texture).isTexture === true;

/**
 * Free the GPU memory of everything under `root` that Kit and Company do not keep: every
 * geometry, material and texture for which `owns` says false, batches, instance buffers,
 * bone textures and shadow maps. Render-target textures are left to whoever owns the target.
 * Nothing under `root` may be drawn afterwards.
 */
export function sweep(root: Object3D, owns: (x: object) => boolean): Swept {
  const count: Swept = { geometries: 0, materials: 0, textures: 0, others: 0 };
  const seen = new Set<object>();
  const once = (x: object): boolean => { if (seen.has(x) || owns(x)) return false; seen.add(x); return true; };
  const texture = (t: Texture): void => {
    if ((t as { isRenderTargetTexture?: boolean }).isRenderTargetTexture || !once(t)) return;
    t.dispose();
    count.textures++;
  };
  const material = (m: Material): void => {
    if (!once(m)) return;
    for (const v of Object.values(m)) if (isTexture(v)) texture(v);
    const uniforms = (m as { uniforms?: Record<string, { value: unknown } | undefined> }).uniforms;
    if (uniforms) for (const u of Object.values(uniforms)) if (isTexture(u?.value)) texture(u.value);
    m.dispose();
    count.materials++;
  };
  root.traverse((o) => {
    const mesh = o as Object3D & {
      geometry?: BufferGeometry; material?: Material | Material[]; skeleton?: Skeleton;
      isBatchedMesh?: boolean; isInstancedMesh?: boolean; isLight?: boolean; dispose?: () => void;
    };
    // Batches and instanced meshes hold textures and buffers of their own; a light's dispose frees its shadow map.
    if ((mesh.isBatchedMesh || mesh.isInstancedMesh || mesh.isLight) && typeof mesh.dispose === 'function' && once(mesh)) {
      // A batch frees its geometry itself, and cannot be asked twice.
      if (mesh.isBatchedMesh && mesh.geometry) seen.add(mesh.geometry);
      mesh.dispose();
      count.others++;
    }
    if (mesh.geometry && once(mesh.geometry)) { mesh.geometry.dispose(); count.geometries++; }
    if (mesh.skeleton && once(mesh.skeleton)) { mesh.skeleton.dispose(); count.others++; }
    for (const m of Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []) material(m);
  });
  const scene = root as Scene;
  if (scene.isScene && isTexture(scene.background)) texture(scene.background);
  return count;
}

/** A place as the game holds it once built. */
export interface LoadedPlace { place: Place; moments?: readonly { moment: Moment }[] }

/**
 * Frees a loaded place: what its moments keep outside the scene, what the place itself
 * registered, the reflection picture and then the scene. Anything Kit or Company still owns
 * is left. The caller has already stopped the place's timelines and shown another scene
 * (`stage.clear()`), and drops the caches' own entries afterwards (`kit.drop`, `cast.drop`).
 * The scene is marked dead: Stage refuses to draw it again in dev builds.
 */
export function disposeLoaded(l: LoadedPlace, stage: Stage, owns: (x: object) => boolean): Swept {
  if (stage.scene === l.place.scene) throw new Error(`Place "${l.place.id}" is still being drawn: call stage.clear() or show another scene first`);
  let failed: unknown;
  const attempt = (fn: () => void): void => { try { fn(); } catch (e) { failed ??= e; } };
  for (const m of l.moments ?? []) attempt(() => m.moment.dispose?.());
  attempt(() => l.place.open?.dispose());
  stage.disposeSky(l.place.scene);
  const count = sweep(l.place.scene, owns);
  l.place.scene.userData.dead = true;
  stage.renderer.renderLists.dispose();
  if (failed) throw failed;
  return count;
}

// ---------------------------------------------------------------- memory, estimated

const BYTES_PER_CHANNEL: Record<number, number> = { 1009: 1, 1010: 1, 1011: 2, 1012: 2, 1013: 4, 1014: 4, 1015: 4, 1016: 2 };
const CHANNELS: Record<number, number> = { 1021: 1, 1024: 1, 1028: 1, 1029: 1, 1030: 2, 1031: 2, 1022: 3, 1023: 4, 1033: 4, 1026: 1, 1027: 2 };

/**
 * Roughly what one texture takes on the graphics card: width x height x bytes per pixel,
 * a third more with mipmaps, six times for a cube. `renderer.info` counts textures but not
 * their size, so the memory check adds these up; it is an estimate, not a measurement.
 */
export function textureBytes(t: Texture): number {
  const image = t.image as { width?: number; height?: number; depth?: number } | { width?: number; height?: number }[] | null | undefined;
  const one = Array.isArray(image) ? image[0] : image;
  const w = one?.width ?? 0;
  const h = one?.height ?? 0;
  if (!w || !h) return 0;
  const faces = Array.isArray(image) ? image.length : (t as { isCubeTexture?: boolean }).isCubeTexture ? 6 : 1;
  const depth = (one as { depth?: number }).depth ?? 1;
  const pixel = (BYTES_PER_CHANNEL[t.type] ?? 1) * (CHANNELS[t.format] ?? 4);
  const mips = t.generateMipmaps || (t.mipmaps?.length ?? 0) > 1 ? 4 / 3 : 1;
  return w * h * depth * faces * pixel * mips;
}

/**
 * Every texture and render-target picture reachable from these roots and lists, each once:
 * what materials hold in their slots and uniforms, shadow maps of lights, and whatever a
 * place registered that is a texture or carries one (`texture`, `textures`, `target`).
 */
export function texturesIn(roots: Iterable<Object3D>, extra: Iterable<unknown> = []): Set<Texture> {
  const found = new Set<Texture>();
  const take = (v: unknown): void => {
    if (isTexture(v)) { found.add(v); return; }
    if (!v || typeof v !== 'object') return;
    const x = v as { texture?: unknown; textures?: unknown; target?: unknown; depthTexture?: unknown };
    if (isTexture(x.texture)) found.add(x.texture);
    if (Array.isArray(x.textures)) for (const t of x.textures) if (isTexture(t)) found.add(t);
    if (isTexture(x.depthTexture)) found.add(x.depthTexture);
    if (x.target && x.target !== v) take(x.target);
  };
  for (const root of roots) {
    root.traverse((o) => {
      const mesh = o as Object3D & { material?: Material | Material[]; shadow?: { map?: unknown }; skeleton?: { boneTexture?: unknown } };
      for (const m of Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []) {
        for (const v of Object.values(m)) if (isTexture(v)) found.add(v);
        const uniforms = (m as { uniforms?: Record<string, { value: unknown } | undefined> }).uniforms;
        if (uniforms) for (const u of Object.values(uniforms)) take(u?.value);
      }
      take(mesh.shadow?.map);
      take(mesh.skeleton?.boneTexture);
    });
    const scene = root as Scene;
    if (scene.isScene) { take(scene.background); take(scene.environment); }
  }
  for (const x of extra) take(x);
  return found;
}
