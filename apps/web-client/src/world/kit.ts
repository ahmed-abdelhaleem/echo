import {
  BufferGeometry, Color, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, Object3D, RepeatWrapping,
  SRGBColorSpace, TextureLoader, Vector2, Vector3, type ColorRepresentation, type MeshPhysicalMaterial, type Texture,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { shrink, type Lean } from './shrink';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export type Surface =
  | 'wood_floor_worn' | 'herringbone_parquet' | 'beige_wall_001' | 'painted_plaster_wall' | 'asphalt_02' | 'concrete_pavement_02'
  | 'red_brick_03' | 'rough_linen' | 'poly_wool_herringbone' | 'long_white_tiles' | 'oak_veneer_01' | 'dark_wood' | 'curly_teddy_natural'
  | 'leafy_grass' | 'gravel_floor' | 'cobblestone_square' | 'dark_rock' | 'roof_slates_02' | 'clay_roof_tiles_02' | 'corrugated_iron'
  | 'sand_03' | 'aerial_beach_01' | 'clay_block_wall' | 'mud_cracked_dry_03' | 'snow_01' | 'snow_02' | 'coral_ground_02' | 'palm_bark';

export interface SurfaceOptions {
  /** Metres covered by one repeat of the texture. */
  size?: number;
  color?: ColorRepresentation;
  roughness?: number;
  normal?: number;
  /** Remove the photo's own hue so `color` fully decides it. */
  grey?: boolean;
  env?: number;
}

/** One cached thing: who has asked for it, and how to free it. */
interface Entry { users: Set<string>; free(): void }

/** Asked for through the kit itself, not through a place's view: kept for the life of the page. */
const EVERYONE = '*';

/**
 * Loads shared models and textures once and hands out clones.
 *
 * Each place is given its own view, `kit.for(id)`: the same caches, with the place's name
 * noted on everything it asks for, hits included. When a place is unloaded `drop(id, alive)`
 * frees what no place still loaded has asked for. `owns(x)` says whether a geometry, material
 * or texture is the cache's own, so the scene sweep leaves it alone (a clone is not, and is swept).
 */
export class Kit {
  private readonly textures = new Map<string, Promise<Texture>>();
  private readonly models = new Map<string, Promise<Group>>();
  private readonly loader = new TextureLoader();
  private readonly gltf = new GLTFLoader();
  private readonly surfaces = new Map<string, Promise<MeshStandardMaterial>>();
  /** Per cache key ('t:', 's:', 'm:' and the cache's own key). Shared by every view. */
  private readonly entries = new Map<string, Entry>();
  /** Every geometry, material and texture inside what is cached. */
  private readonly owned = new WeakSet<object>();
  /** Surfaces that have finished loading, for `fingerprint`. */
  private readonly made = new Map<string, MeshStandardMaterial>();
  /** Numbers shader hooks, so `fingerprint` can tell whether a material still has the same one. */
  private readonly hooks: { ids: WeakMap<object, number>; next: number } = { ids: new WeakMap(), next: 1 };
  /** The place this view asks on behalf of. */
  private readonly user: string = EVERYONE;
  /** Surfaces asked for through this view come with smaller pictures, cached apart from the shipped size. */
  private readonly lean: Lean | null = null;

  constructor(readonly base: string, private readonly anisotropy = 8) {}

  /** A view for one place: the same caches, with `id` noted on whatever is asked for through it. */
  for(id: string, o: { lean?: Lean | null } = {}): Kit {
    const view = Object.create(this) as { user: string; lean: Lean | null };
    view.user = id;
    view.lean = o.lean ?? null;
    return view as unknown as Kit;
  }

  /** Whether this geometry, material or texture belongs to the cache (and so must outlive any one scene). */
  owns(x: object): boolean { return this.owned.has(x); }

  /**
   * A place is gone: forget that it asked, and free and forget whatever no place in `alive`
   * (nor the kit itself) has asked for. Returns how many cached things were freed.
   */
  drop(id: string, alive: ReadonlySet<string>): number {
    let freed = 0;
    for (const [key, e] of this.entries) {
      e.users.delete(id);
      if (e.users.has(EVERYONE) || [...e.users].some((u) => alive.has(u))) continue;
      e.free();
      this.entries.delete(key);
      freed++;
    }
    return freed;
  }

  /**
   * Each cached surface's program key and which shader hook it carries. A place that changed
   * a shared material instead of cloning it (open/patch.ts) shows up as a difference here.
   */
  fingerprint(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [key, m] of this.made) {
      let id = this.hooks.ids.get(m.onBeforeCompile);
      if (!id) this.hooks.ids.set(m.onBeforeCompile, id = this.hooks.next++);
      out[key] = `${m.customProgramCacheKey()}#${id}#${Object.keys(m.defines ?? {}).sort().join(',')}`;
    }
    return out;
  }

  /** How many things are cached, and by whom: for the memory check. */
  census(): { textures: number; surfaces: number; models: number; users: Record<string, number> } {
    const users: Record<string, number> = {};
    for (const e of this.entries.values()) for (const u of e.users) users[u] = (users[u] ?? 0) + 1;
    return { textures: this.textures.size, surfaces: this.surfaces.size, models: this.models.size, users };
  }

  /** Every cached texture that has loaded, for adding up memory. */
  *loadedTextures(): Iterable<Texture> { yield* this.live; }
  private readonly live = new Set<Texture>();

  /** Note who asks, on a hit as well: a place that only ever hits the cache still needs the entry kept. */
  private note(key: string, free: () => void): void {
    let e = this.entries.get(key);
    if (!e) this.entries.set(key, e = { users: new Set(), free });
    e.users.add(this.user);
  }

  texture(file: string, colour: boolean): Promise<Texture> {
    // A lean view's smaller picture is another entry: a place given the shipped size never sees it.
    const by = this.lean ? (colour ? this.lean.colour : /_normal$/.test(file) ? this.lean.normal : this.lean.other ?? 1) : 1;
    const key = by > 1 ? `${file}${colour}/${by}` : `${file}${colour}`;
    let t = this.textures.get(key);
    if (!t) {
      const ready = (x: Texture): Texture => {
        x.wrapS = RepeatWrapping;
        x.wrapT = RepeatWrapping;
        x.anisotropy = this.anisotropy;
        if (colour) x.colorSpace = SRGBColorSpace;
        this.owned.add(x);
        this.live.add(x);
        return x;
      };
      const loading = this.loader.loadAsync(`${this.base}materials/${file}.webp`);
      t = by > 1 ? loading.then(async (x) => { await shrink(x, by); return ready(x); }) : loading.then(ready);
      this.textures.set(key, t);
    }
    const loading = t;
    this.note(`t:${key}`, () => {
      this.textures.delete(key);
      // Still loading: free it when it arrives. A failed load has nothing to free.
      void loading.then((x) => { this.live.delete(x); x.dispose(); }, () => {});
    });
    return t;
  }

  /** A physically based surface whose texture is measured in metres. */
  surface(id: Surface, options: SurfaceOptions = {}): Promise<MeshStandardMaterial> {
    const key = id + JSON.stringify(options) + (this.lean ? `/lean${this.lean.colour},${this.lean.normal},${this.lean.other ?? 1}` : '');
    let m = this.surfaces.get(key);
    // Asked for on a hit too, so the three maps are noted for this place.
    const maps = Promise.all([this.texture(`${id}_color`, true), this.texture(`${id}_normal`, false), this.texture(`${id}_arm`, false)]);
    if (!m) {
      m = maps.then(([map, nor, arm]) => {
        const size = options.size ?? 1;
        const scaled = [map, nor, arm].map((t) => {
          const c = t.clone();
          c.repeat.set(1 / size, 1 / size);
          c.needsUpdate = true;
          this.owned.add(c);
          this.live.add(c);
          return c;
        });
        const mat = new MeshStandardMaterial({
          name: id, map: scaled[0], normalMap: scaled[1], roughnessMap: scaled[2], aoMap: scaled[2],
          color: new Color(options.color ?? 0xffffff), roughness: options.roughness ?? 1, metalness: 0,
          envMapIntensity: options.env ?? 0.5,
        });
        mat.normalScale = new Vector2(options.normal ?? 1, options.normal ?? 1);
        if (options.grey) {
          mat.onBeforeCompile = (s) => {
            s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `
              vec4 sampledDiffuseColor = texture2D( map, vMapUv );
              float tone = dot( sampledDiffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) );
              diffuseColor.rgb *= clamp( tone * 2.2, 0.0, 1.35 );`);
          };
          mat.customProgramCacheKey = () => 'grey';
        }
        this.owned.add(mat);
        this.made.set(key, mat);
        return mat;
      });
      this.surfaces.set(key, m);
    }
    const loading = m;
    this.note(`s:${key}`, () => {
      this.surfaces.delete(key);
      this.made.delete(key);
      void loading.then((mat) => {
        for (const t of [mat.map, mat.normalMap, mat.roughnessMap]) if (t) { this.live.delete(t); t.dispose(); }
        mat.dispose();
      }, () => {});
    });
    return m;
  }

  async model(file: string, parts?: RegExp): Promise<Group> {
    // A lean view's model has smaller pictures and is another entry, as with textures.
    const by = this.lean?.props ?? 1;
    const id = by > 1 ? `${file}/${by}` : file;
    let g = this.models.get(id);
    if (!g) {
      const loading = this.gltf.loadAsync(`${this.base}props/${file}.glb`);
      const sized = by > 1 ? loading.then(async (x) => {
        // Once per picture: two textures of a model may share one (it is the picture that is made smaller).
        const seen = new Map<object, Texture>();
        x.scene.traverse((o) => { const mat = (o as Mesh).material; if ((o as Mesh).isMesh && mat) for (const t of texturesOf(mat)) if (!seen.has(t.source)) seen.set(t.source, t); });
        await Promise.all([...seen.values()].map((t) => shrink(t, by, 256)));
        return x;
      }) : loading;
      g = sized.then((x) => {
        x.scene.traverse((o) => {
          const mesh = o as Mesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          const mat = mesh.material as MeshStandardMaterial;
          mat.envMapIntensity = 0.6;
          const glass = mat as MeshPhysicalMaterial;
          if (glass.transmission > 0) {
            // Real refraction draws the whole room a second time. Thin glass looks the same as a clear film.
            glass.transmission = 0;
            glass.transparent = true;
            glass.opacity = 0.22;
            glass.depthWrite = false;
          }
          if (mat.map) mat.map.anisotropy = 4;
          this.owned.add(mesh.geometry);
          for (const t of texturesOf(mat)) { this.owned.add(t); this.live.add(t); }
          this.owned.add(mat);
        });
        return x.scene;
      });
      this.models.set(id, g);
    }
    const loading = g;
    this.note(`m:${id}`, () => {
      this.models.delete(id);
      void loading.then((scene) => scene.traverse((o) => {
        const mesh = o as Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
        const mat = mesh.material as MeshStandardMaterial;
        for (const t of texturesOf(mat)) { this.live.delete(t); t.dispose(); }
        mat.dispose();
      }), () => {});
    });
    const copy = (await g).clone(true);
    if (parts) {
      const drop: Object3D[] = [];
      copy.traverse((o) => { if ((o as Mesh).isMesh && !parts.test(o.name) && !parts.test(o.parent?.name ?? '')) drop.push(o); });
      for (const o of drop) o.removeFromParent();
    }
    return copy;
  }

  /** Clone a model and set it down in the world. */
  async put(parent: Object3D, id: string, x: number, y: number, z: number, yaw = 0, options: { scale?: number; parts?: RegExp; name?: string } = {}): Promise<Group> {
    const g = await this.model(id, options.parts);
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    if (options.scale) g.scale.setScalar(options.scale);
    g.name = options.name ?? id;
    parent.add(g);
    return g;
  }
}

/** Every texture a material holds in one of its own slots. */
function texturesOf(m: object): Texture[] {
  return Object.values(m).filter((v): v is Texture => !!v && (v as Texture).isTexture === true);
}

const n = new Vector3();

/** Project UVs in metres from the dominant axis of each face. */
export function metreUV(g: BufferGeometry, offset = 0): BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  const p = flat.attributes.position;
  const uv = new Float32Array(p.count * 2);
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1);
    c.fromBufferAttribute(p, i + 2);
    n.subVectors(b, a).cross(c.sub(a)).set(Math.abs(n.x), Math.abs(n.y), Math.abs(n.z));
    for (let k = 0; k < 3; k++) {
      a.fromBufferAttribute(p, i + k);
      const [u, v] = n.y >= n.x && n.y >= n.z ? [a.x, a.z] : n.x >= n.z ? [a.z, a.y] : [a.x, a.y];
      uv[(i + k) * 2] = u + offset;
      uv[(i + k) * 2 + 1] = v + offset;
    }
  }
  flat.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  return flat;
}

/** A box with softened edges, so it catches light like something manufactured. */
export function slab(w: number, h: number, d: number, material: MeshStandardMaterial, bevel = 0.006): Mesh {
  const r = Math.min(bevel, w / 2.01, h / 2.01, d / 2.01);
  const mesh = new Mesh(metreUV(new RoundedBoxGeometry(w, h, d, 2, r)), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Place something; a turn it already has is kept unless a new one is given. */
export function at<T extends Object3D>(o: T, x: number, y: number, z: number, yaw?: number): T {
  o.position.set(x, y, z);
  if (yaw !== undefined) o.rotation.y = yaw;
  return o;
}

export function plain(color: ColorRepresentation, roughness = 0.6, metalness = 0, extra: Partial<MeshStandardMaterial> = {}): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color, roughness, metalness, envMapIntensity: 0.6 });
  Object.assign(m, extra);
  return m;
}
