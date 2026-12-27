import type { BufferGeometry, Material, Mesh, Texture } from 'three';
import { ClipLibrary } from '../character/clips';
import { loadPersonModel, Person, type GaitStyle, type PersonModel } from '../character/person';
import type { Cast, CastName } from '../places/place';
import type { Lean } from '../world/shrink';

/** Bodies that move with the women's motion capture. */
const WOMEN = new Set<string>(['noor', 'amira', 'mara', 'elder', 'tourist', 'volunteer', 'child_a', 'town_b']);

/** Townspeople with their own body, for stories and the crowd. See CREDITS.md for each one's source. */
export const TOWNSFOLK = ['berk', 'mara', 'busker', 'fisher', 'elder', 'tourist', 'cyclist', 'volunteer', 'teen', 'child_a', 'child_b', 'town_a', 'town_b', 'town_c'] as const;
export type Townsfolk = (typeof TOWNSFOLK)[number];

/** Older bodies, who walk with the slow and stroll clips. */
const OLDER = new Set<string>(['elder', 'fisher', 'town_a', 'visitor']);

/** Walking style of a body: 'f' or 'm' motion capture. */
export const styleOf = (name: string): 'f' | 'm' => (WOMEN.has(name) ? 'f' : 'm');

/** How a body walks unless a story says otherwise: older people slowly. */
export const gaitOf = (name: string): GaitStyle => (OLDER.has(name) ? 'slow' : 'normal');

/** After a body's name in the cache: the same body with smaller pictures. */
const SMALL = '@small';
const NEAR = '@near';

/** Asked for through the company itself, not through a place's view: kept for the life of the page. */
const EVERYONE = '*';

/**
 * Loads each body once and hands out independent people.
 *
 * As with `Kit`, each place gets a view (`cast.for(id)`) that notes who asked for which body;
 * `drop(id, alive)` frees the bodies no loaded place has asked for, and `owns(x)` tells the
 * scene sweep which geometries, materials and textures are a cached body's own. A person's
 * skeleton and any tinted material are that person's, not the cache's, and are swept.
 */
export class Company implements Cast {
  private readonly models = new Map<string, Promise<PersonModel>>();
  private readonly users = new Map<string, Set<string>>();
  private readonly owned = new WeakSet<object>();
  private readonly live = new Set<Texture>();
  private readonly user: string = EVERYONE;
  /** Bodies asked for through this view come with smaller pictures, unless asked for `full`. */
  private readonly lean: Lean | null = null;
  private constructor(private readonly base: string, readonly clips: ClipLibrary) {}

  static async load(base: string): Promise<Company> {
    return new Company(base, await ClipLibrary.load(base));
  }

  /** A view for one place: the same bodies, with `id` noted on each one asked for through it. */
  for(id: string, o: { lean?: Lean | null } = {}): Company {
    const view = Object.create(this) as { user: string; lean: Lean | null };
    view.user = id;
    view.lean = o.lean ?? null;
    return view as unknown as Company;
  }

  owns(x: object): boolean { return this.owned.has(x); }

  /** A place is gone: free and forget the bodies nobody in `alive` (nor the company itself) has asked for. */
  drop(id: string, alive: ReadonlySet<string>): number {
    let freed = 0;
    for (const [name, users] of this.users) {
      users.delete(id);
      if (users.has(EVERYONE) || [...users].some((u) => alive.has(u))) continue;
      const loading = this.models.get(name);
      this.models.delete(name);
      this.users.delete(name);
      freed++;
      void loading?.then((m) => eachPart(m, (geometry, material) => {
        geometry.dispose();
        for (const t of texturesOf(material)) { this.live.delete(t); t.dispose(); }
        material.dispose();
      }), () => {});
    }
    return freed;
  }

  /** Which bodies are cached, and every texture of theirs that has loaded: for the memory check. */
  census(): { bodies: string[] } { return { bodies: [...this.models.keys()] }; }
  *loadedTextures(): Iterable<Texture> { yield* this.live; }

  /**
   * `full`: for the one body the camera is always close to (the player's). Through a lean view
   * it keeps its colour pictures as shipped and its normal maps at half; elsewhere it changes
   * nothing. The sizes of a body are cached apart.
   */
  async person(body: CastName, o: { full?: boolean } = {}): Promise<Person> {
    // One async function and no step more than before for a body at its shipped size: Harbor's
    // build depends on the order its bodies arrive in (api.md, section 7).
    // In a lean place the body seen from close keeps its colour as shipped and gives up half of its normal maps only.
    const lean = this.lean && o.full ? { colour: 1, normal: Math.max(this.lean.normal / 2, 1) } : this.lean;
    const name = lean ? `${body}${o.full ? NEAR : SMALL}` : body;
    let m = this.models.get(name);
    if (!m) {
      this.models.set(name, m = lean ? loadPersonModel(this.base, body, 4, lean) : loadPersonModel(this.base, body));
      // Noted on the side, not in the chain the callers wait on: the order in which bodies
      // arrive at their builders stays exactly what it was.
      void m.then((model) => eachPart(model, (geometry, material) => {
        this.owned.add(geometry);
        this.owned.add(material);
        for (const t of texturesOf(material)) { this.owned.add(t); this.live.add(t); }
      }), () => {});
    }
    let users = this.users.get(name);
    if (!users) this.users.set(name, users = new Set());
    users.add(this.user);
    // In the new (lean) places bodies are culled with bounds that follow them; Harbor's never are.
    return new Person(await m, this.clips, styleOf(body), { gait: gaitOf(body), ...(this.lean ? { bounds: true } : {}) });
  }
}

function eachPart(model: PersonModel, fn: (geometry: BufferGeometry, material: Material) => void): void {
  model.scene.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) fn(mesh.geometry, m);
  });
}

function texturesOf(m: object): Texture[] {
  return Object.values(m).filter((v): v is Texture => !!v && (v as Texture).isTexture === true);
}
