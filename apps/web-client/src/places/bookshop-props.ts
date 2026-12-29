import {
  BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry, DoubleSide, Euler, Float32BufferAttribute, Group, LatheGeometry, Matrix4, Mesh,
  MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, SphereGeometry, SRGBColorSpace, TorusGeometry, TubeGeometry, Vector2, Vector3,
} from 'three';
import { grip, type ItemSpec } from '../play/item';
import { at, plain, slab } from '../world/kit';
import { painted, rod, seeded } from '../world/models';

// ------------------------------------------------------------ the spines

const COLUMNS = 32;
const ROWS = 2;
const CELL = { w: 32, h: 256 };
/** Designs in the spine atlas; the last cell of the last row is plain white for page edges. */
export const DESIGNS = COLUMNS * ROWS - 1;

const PALETTE = ['#5e2621', '#26344a', '#2a4033', '#7a5c2a', '#b9ab8e', '#1c1a19', '#2a5256', '#8f7032', '#5c3a52', '#8a3c28', '#36304a', '#46603a', '#9a8a70', '#4f3324', '#742a31', '#3a5468', '#6b5a48', '#3b2a22', '#87775f', '#a0522d'];

/** Base colour of each design, so the covers can match their spine. */
const BASES: string[] = [];

/** Every spine the shop has: cloth, leather, paperbacks and jackets, with bands, labels and lines of lettering. */
export function spineAtlas(): CanvasTexture {
  const r = seeded(71);
  const t = painted(COLUMNS * CELL.w, ROWS * CELL.h, (c) => {
    c.fillStyle = '#f4efe4';
    c.fillRect(0, 0, COLUMNS * CELL.w, ROWS * CELL.h);
    for (let i = 0; i < DESIGNS; i++) {
      const x = (i % COLUMNS) * CELL.w;
      const y = Math.floor(i / COLUMNS) * CELL.h;
      const kind = r();
      const base = kind < 0.12 ? ['#e6dcc4', '#ddd2b8', '#e9e0cc'][Math.floor(r() * 3)] : PALETTE[Math.floor(r() * PALETTE.length)];
      BASES[i] = base;
      c.fillStyle = base;
      c.fillRect(x, y, CELL.w, CELL.h);
      const gold = r() < 0.6 ? 'rgba(201,162,79,0.75)' : 'rgba(217,210,191,0.55)';
      const ink = kind < 0.12 ? 'rgba(29,26,23,0.8)' : gold;
      if (kind < 0.12) {
        // Paperback: a coloured band top and bottom, black lettering between.
        const band = ['#b85a2a', '#3f6a4a', '#2f4d74', '#7c2f35', '#a8862a'][Math.floor(r() * 5)];
        c.fillStyle = band;
        c.fillRect(x, y, CELL.w, 40 + r() * 20);
        c.fillRect(x, y + CELL.h - 34, CELL.w, 34);
      } else if (kind < 0.48) {
        // Leather: raised bands across the spine catch the light.
        for (let b = 0; b < 5; b++) {
          const by = y + 34 + b * 44;
          c.fillStyle = 'rgba(0,0,0,0.35)';
          c.fillRect(x, by + 4, CELL.w, 3);
          c.fillStyle = 'rgba(255,240,210,0.25)';
          c.fillRect(x, by, CELL.w, 4);
        }
        c.fillStyle = r() < 0.5 ? '#5c1f1a' : '#1d1b19';
        c.fillRect(x + 3, y + 84, CELL.w - 6, 34);
      } else if (kind < 0.75) {
        // Cloth with gilt rules.
        c.fillStyle = gold;
        for (const by of [14, 20, CELL.h - 22, CELL.h - 16]) c.fillRect(x, y + by, CELL.w, 2);
      } else {
        // A dust jacket: a bold block of colour and the publisher's mark at the foot.
        c.fillStyle = PALETTE[Math.floor(r() * PALETTE.length)];
        c.fillRect(x, y + 120 + r() * 60, CELL.w, 60);
        c.fillStyle = '#efe8d6';
        c.beginPath();
        c.arc(x + CELL.w / 2, y + CELL.h - 18, 6, 0, 7);
        c.fill();
      }
      // Title and author, as short runs of lettering down the spine.
      c.fillStyle = ink;
      let ly = y + 50 + r() * 20;
      const words = 2 + Math.floor(r() * 4);
      for (let w = 0; w < words; w++) {
        const len = 8 + r() * 20;
        // Letters, not a bar: a broken run of little marks.
        for (let k = 0; k < len; k += 4) if (r() > 0.12) c.fillRect(x + CELL.w / 2 - 2 + (r() - 0.5), ly + k, 4, 3);
        ly += len + 7;
      }
      for (let k = 0; k < 16; k += 4) c.fillRect(x + CELL.w / 2 - 1.5, y + CELL.h - 66 + k, 3, 3);
      // Wear: faded tops, scuffed edges, a little grime.
      const fade = c.createLinearGradient(0, y, 0, y + 60);
      fade.addColorStop(0, 'rgba(255,245,225,0.28)');
      fade.addColorStop(1, 'rgba(255,245,225,0)');
      c.fillStyle = fade;
      c.fillRect(x, y, CELL.w, 60);
      c.fillStyle = 'rgba(0,0,0,0.18)';
      c.fillRect(x, y, 2, CELL.h);
      c.fillRect(x + CELL.w - 2, y, 2, CELL.h);
      for (let k = 0; k < 40; k++) {
        c.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.07)';
        c.fillRect(x + r() * CELL.w, y + r() * CELL.h, 1 + r() * 3, 1 + r() * 4);
      }
    }
  });
  t.anisotropy = 4;
  return t;
}

const tmp = new Vector3();
const nrm = new Vector3();

/**
 * Hundreds of books as one mesh: a box each, spine painted from the atlas, covers in the
 * spine's colour and the page edges cream. One draw call for a whole wall of them.
 */
export class BookMass {
  private readonly pos: number[] = [];
  private readonly norm: number[] = [];
  private readonly uv: number[] = [];
  private readonly col: number[] = [];
  private readonly index: number[] = [];
  count = 0;

  /** A book with its spine toward local +Z, standing on y = 0, centred on x and z. */
  add(m: Matrix4, thick: number, tall: number, deep: number, design: number, shade = 1): void {
    const d = design % DESIGNS;
    const u0 = ((d % COLUMNS) * CELL.w + 1) / (COLUMNS * CELL.w);
    const u1 = ((d % COLUMNS) * CELL.w + CELL.w - 1) / (COLUMNS * CELL.w);
    const v1 = 1 - (Math.floor(d / COLUMNS) * CELL.h) / (ROWS * CELL.h);
    const v0 = 1 - (Math.floor(d / COLUMNS) * CELL.h + CELL.h) / (ROWS * CELL.h);
    const cover = new Color(BASES[d] ?? '#7a5a40').multiplyScalar(0.92 * shade);
    const page = new Color(0xe8dcc0).multiplyScalar(shade);
    const white = [(COLUMNS * CELL.w - 8) / (COLUMNS * CELL.w), 1 - (CELL.h + 8) / (ROWS * CELL.h)];
    const coverUV = [(u0 + u1) / 2, (v0 + v1) / 2];
    const x = thick / 2;
    const z = deep / 2;
    const face = (corners: number[][], n: number[], uvs: number[][], c: Color): void => {
      const base = this.pos.length / 3;
      nrm.set(n[0], n[1], n[2]).transformDirection(m);
      for (let i = 0; i < 4; i++) {
        tmp.set(corners[i][0], corners[i][1], corners[i][2]).applyMatrix4(m);
        this.pos.push(tmp.x, tmp.y, tmp.z);
        this.norm.push(nrm.x, nrm.y, nrm.z);
        this.uv.push(uvs[i][0], uvs[i][1]);
        this.col.push(c.r, c.g, c.b);
      }
      this.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    const spine = new Color(shade, shade, shade);
    const same = (p: number[]): number[][] => [p, p, p, p];
    // Spine, back, the two covers, top and bottom.
    face([[-x, 0, z], [x, 0, z], [x, tall, z], [-x, tall, z]], [0, 0, 1], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], spine);
    face([[x, 0, -z], [-x, 0, -z], [-x, tall, -z], [x, tall, -z]], [0, 0, -1], same(coverUV), cover);
    face([[x, 0, z], [x, 0, -z], [x, tall, -z], [x, tall, z]], [1, 0, 0], same(coverUV), cover);
    face([[-x, 0, -z], [-x, 0, z], [-x, tall, z], [-x, tall, -z]], [-1, 0, 0], same(coverUV), cover);
    // The top shows the boards either side of the page block.
    const b = Math.min(0.003, thick * 0.12);
    face([[-x + b, tall, z - b], [x - b, tall, z - b], [x - b, tall, -z], [-x + b, tall, -z]], [0, 1, 0], same(white), page);
    face([[-x, tall, z], [-x + b, tall, z], [-x + b, tall, -z], [-x, tall, -z]], [0, 1, 0], same(coverUV), cover);
    face([[x - b, tall, z], [x, tall, z], [x, tall, -z], [x - b, tall, -z]], [0, 1, 0], same(coverUV), cover);
    face([[-x + b, tall, z], [x - b, tall, z], [x - b, tall, z - b], [-x + b, tall, z - b]], [0, 1, 0], same(coverUV), cover);
    face([[-x, 0, -z], [x, 0, -z], [x, 0, z], [-x, 0, z]], [0, -1, 0], same(white), page);
    this.count++;
  }

  mesh(atlas: CanvasTexture): Mesh {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.norm, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new Float32BufferAttribute(this.col, 3));
    g.setIndex(this.index);
    const m = new Mesh(g, new MeshStandardMaterial({ map: atlas, vertexColors: true, roughness: 0.72, envMapIntensity: 0.4 }));
    m.castShadow = true;
    m.receiveShadow = true;
    m.name = 'books';
    return m;
  }
}

/** One shelf to fill, in the shelving's own space: books from x0 to x1 standing at y, spines toward +Z at `front`. */
export interface Row { x0: number; x1: number; y: number; front: number; depth: number; clear: number; skip?: [number, number][] }

const q = new Quaternion();
const e = new Euler();
const ONE = new Vector3(1, 1, 1);

/** Book heights cluster round the common formats, with the odd tall art book. */
function size(r: () => number): number {
  const k = r();
  return k < 0.35 ? 0.18 + r() * 0.02 : k < 0.75 ? 0.21 + r() * 0.03 : k < 0.93 ? 0.24 + r() * 0.04 : 0.28 + r() * 0.04;
}

/**
 * Fill a shelf the way a real one fills: runs of a set, odd sizes, a gap, a book leaning
 * into it, a short stack lying flat. `place` turns shelving space into world space.
 */
export function fillRow(books: BookMass, row: Row, place: Matrix4, r: () => number): void {
  let x = row.x0 + 0.004;
  let run = 0;
  let runDesign = 0;
  let runTall = 0.24;
  let runThick = 0.03;
  const local = new Matrix4();
  const put = (cx: number, y: number, tilt: number, thick: number, tall: number, deep: number, design: number, push: number): void => {
    q.setFromEuler(e.set(0, 0, tilt));
    local.compose(tmp.set(cx, y, row.front - deep / 2 - push), q, ONE);
    books.add(local.premultiply(place), thick, tall, deep, design, 0.62 + r() * 0.42);
  };
  const blocked = (a: number, b: number): [number, number] | undefined => row.skip?.find(([s0, s1]) => b > s0 && a < s1);
  while (x < row.x1 - 0.02) {
    const k = r();
    if (run === 0 && k < 0.05) { x += 0.03 + r() * 0.1; continue; }
    if (run === 0 && k < 0.1 && row.x1 - x > 0.3) {
      // A few lying flat, the biggest at the bottom.
      const w = 0.22 + r() * 0.08;
      const deep = Math.min(row.depth - 0.02, 0.16 + r() * 0.06);
      if (blocked(x, x + w)) { x = blocked(x, x + w)![1] + 0.004; continue; }
      let y = row.y;
      const n = 2 + Math.floor(r() * 4);
      for (let i = 0; i < n && y < row.y + row.clear - 0.08; i++) {
        const thick = 0.025 + r() * 0.03;
        // Turned onto its side: its height now runs toward -x from the right end of the stack.
        const tall = w * (0.9 - i * 0.05);
        q.setFromEuler(e.set(0, (r() - 0.5) * 0.08, Math.PI / 2));
        local.compose(tmp.set(x + w - (w - tall) * r() * 0.5, y + thick / 2, row.front - deep / 2 - 0.01), q, ONE);
        books.add(local.premultiply(place), thick, tall, deep, Math.floor(r() * DESIGNS), 0.85 + r() * 0.2);
        y += thick;
      }
      x += w + 0.01;
      continue;
    }
    if (run === 0) {
      runDesign = Math.floor(r() * DESIGNS);
      run = r() < 0.2 ? 3 + Math.floor(r() * 6) : 1;
      runTall = Math.min(row.clear - 0.02, size(r));
      runThick = 0.016 + r() * r() * 0.05;
    }
    const thick = run > 1 ? runThick : 0.014 + r() * r() * 0.055;
    const tall = run > 1 ? runTall : Math.min(row.clear - 0.02, size(r));
    const deep = Math.min(row.depth - 0.015, tall * (0.6 + r() * 0.15));
    const gap = blocked(x, x + thick);
    if (gap) { x = gap[1] + 0.004; run = 0; continue; }
    if (x + thick > row.x1) break;
    put(x + thick / 2, row.y, 0, thick, tall, deep, run > 1 ? runDesign : Math.floor(r() * DESIGNS), r() * r() * 0.05);
    x += thick + 0.0015;
    run--;
    // Now and then the row ends early and the last book leans over into the space.
    if (run === 0 && r() < 0.04 && row.x1 - x > 0.16) {
      const t2 = 0.025 + r() * 0.025;
      const h2 = Math.min(row.clear - 0.04, 0.2 + r() * 0.06);
      const a = 0.25 + r() * 0.25;
      const g2 = blocked(x, x + h2 * Math.sin(a) + t2);
      if (!g2) {
        // Tipped toward the last book: its top rests against it, its foot slides out across the shelf.
        q.setFromEuler(e.set(0, 0, a));
        local.compose(tmp.set(x + (t2 / 2) * Math.cos(a) + h2 * Math.sin(a), row.y + (t2 / 2) * Math.sin(a), row.front - 0.1), q, ONE);
        books.add(local.premultiply(place), t2, h2, Math.min(row.depth - 0.02, 0.17), Math.floor(r() * DESIGNS), 0.9);
        x += h2 * Math.sin(a) + t2 + 0.06 + r() * 0.2;
      }
    }
  }
}

/**
 * Floor-to-ceiling shelving along local X, fronts toward +Z, standing on y = 0.
 * Returns the shelf tops so books can be put on them.
 */
export function shelving(length: number, height: number, depth: number, wood: MeshStandardMaterial, back: MeshStandardMaterial, levels: number[]): { group: Group; bays: [number, number][] } {
  const g = new Group();
  const n = Math.max(1, Math.round(length / 0.9));
  const bay = length / n;
  const side = 0.026;
  g.add(at(slab(length, height, 0.012, back, 0.002), 0, height / 2, -depth + 0.006));
  // Plinth and cornice.
  g.add(at(slab(length, 0.1, 0.03, wood, 0.004), 0, 0.05, -0.015));
  g.add(at(slab(length + 0.04, 0.09, depth + 0.05, wood, 0.01), 0, height - 0.045, -depth / 2 + 0.025));
  g.add(at(slab(length + 0.08, 0.03, depth + 0.08, wood, 0.008), 0, height - 0.105, -depth / 2 + 0.04));
  const bays: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const x = -length / 2 + i * bay;
    g.add(at(slab(side, height - 0.09, depth, wood, 0.004), Math.min(Math.max(x, -length / 2 + side / 2), length / 2 - side / 2), (height - 0.09) / 2, -depth / 2));
    if (i < n) bays.push([x + side / 2, x + bay - side / 2]);
  }
  for (const y of levels) for (const [a, b] of bays) {
    g.add(at(slab(b - a + 0.004, 0.022, depth - 0.014, wood, 0.003), (a + b) / 2, y - 0.011, -depth / 2 - 0.006));
    // A lip along the front edge, as old shelves have.
    g.add(at(slab(b - a + 0.004, 0.034, 0.016, wood, 0.003), (a + b) / 2, y - 0.017, -0.008));
  }
  return { group: g, bays };
}

// ------------------------------------------------------------ things in the shop

/** An old hardback, held: local +Z is the front cover, +Y the top edge; it hinges on -X (the spine). */
export interface OldBook extends ItemSpec { open: (amount: number) => void; page: CanvasTexture; write: (lines: string[]) => void }

/** An old hardback's size: width front to spine, height, thickness, metres. */
export const BOOK_SIZE = [0.142, 0.212, 0.028] as const;

/**
 * The one book that sticks out of the east shelves: its spine stands `proud` of the shelf face,
 * its place is cut `gap` along the shelf around where it sits (from its own centre), and it is
 * drawn straight out `pull` (its own depth, so the back edge clears the face) before it turns.
 */
export const PROUD_BOOK = { proud: 0.045, gap: [-0.016, 0.059] as const, pull: 0.15 };

/** How an old hardback is held, and the rough solid the fingers close round. */
export function bookHold(): Pick<ItemSpec, 'shape' | 'main' | 'inspect' | 'carry'> {
  const [w, h, t] = BOOK_SIZE;
  return {
    shape: { kind: 'box', min: [-w / 2 - 0.01, -h / 2, 0], max: [w / 2, h / 2, t] },
    // Fingers hook the top of the spine and draw it out, palm against the spine.
    main: grip([-0.066, 0.04, t / 2], [0.15, 1, 0], [1, 0, 0], 'plate', [-1, 0.2, 0.3]),
    inspect: { right: 0.03, up: 0.0, forward: 0.36, pitch: -0.72 },
    carry: { right: 0.18, up: -0.2, forward: 0.22, pitch: -0.5, yaw: 0.4 },
  };
}

export function oldBook(color: number, title: string): OldBook {
  const g = new Group();
  const cloth = plain(color, 0.8);
  const paper = plain(0xeadfc6, 0.92);
  const [w, h, t] = BOOK_SIZE;
  const back = at(slab(w, h, 0.003, cloth, 0.001), 0, 0, 0.0015);
  const block = at(slab(w - 0.006, h - 0.008, t - 0.006, paper, 0.001), 0.001, 0, t / 2);
  const page = painted(512, 760, () => {});
  const write = (lines: string[]): void => {
    const c = (page.image as HTMLCanvasElement).getContext('2d')!;
    c.fillStyle = '#efe5cf';
    c.fillRect(0, 0, 512, 760);
    // Foxing and a soft shadow toward the gutter.
    const gutter = c.createLinearGradient(0, 0, 80, 0);
    gutter.addColorStop(0, 'rgba(90,70,40,0.25)');
    gutter.addColorStop(1, 'rgba(90,70,40,0)');
    c.fillStyle = gutter;
    c.fillRect(0, 0, 80, 760);
    const r = seeded(lines.join('').length);
    for (let i = 0; i < 18; i++) { c.fillStyle = `rgba(150,110,60,${0.04 + r() * 0.06})`; c.beginPath(); c.arc(r() * 512, r() * 760, 3 + r() * 10, 0, 7); c.fill(); }
    c.fillStyle = '#2b2520';
    c.font = '22px Georgia, "Times New Roman", serif';
    // Running text either side of the one passage, as grey lines of type.
    for (let y = 90; y < 700; y += 31) {
      if (y > 300 && y < 300 + lines.length * 34 + 10) continue;
      c.fillStyle = 'rgba(43,37,32,0.55)';
      c.fillRect(56, y - 12, 400 - (y % 7) * 6, 9);
    }
    c.fillStyle = '#231d18';
    c.font = 'italic 25px Georgia, "Times New Roman", serif';
    lines.forEach((l, i) => c.fillText(l, 56, 326 + i * 34));
    // Someone before underlined it in pencil.
    c.strokeStyle = 'rgba(60,60,70,0.6)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(54, 334 + (lines.length - 1) * 34);
    c.bezierCurveTo(180, 338 + (lines.length - 1) * 34, 300, 331 + (lines.length - 1) * 34, 440, 336 + (lines.length - 1) * 34);
    c.stroke();
    c.font = '18px Georgia, serif';
    c.fillStyle = '#5a5048';
    c.fillText(String(117 + lines.length * 3), 240, 728);
    page.needsUpdate = true;
  };
  const leaf = new Mesh(new PlaneGeometry(w - 0.008, h - 0.01), new MeshStandardMaterial({ map: page, roughness: 0.92, envMapIntensity: 0.3 }));
  leaf.position.set(0.001, 0, t - 0.0025);
  const hinge = new Group();
  hinge.position.set(-w / 2, 0, t);
  const cover = at(slab(w, h, 0.003, cloth, 0.001), w / 2, 0, 0.0015);
  // The front cover, stamped with the title.
  const stamp = painted(256, 384, (c) => {
    c.fillStyle = `#${new Color(color).getHexString()}`;
    c.fillRect(0, 0, 256, 384);
    c.strokeStyle = '#c9a24f';
    c.lineWidth = 4;
    c.strokeRect(18, 18, 220, 348);
    c.fillStyle = '#d4b062';
    c.font = 'italic 26px Georgia, serif';
    c.textAlign = 'center';
    title.split('\n').forEach((l, i) => c.fillText(l, 128, 150 + i * 34));
  });
  const face = new Mesh(new PlaneGeometry(w - 0.004, h - 0.004), new MeshStandardMaterial({ map: stamp, roughness: 0.75 }));
  face.position.set(w / 2, 0, 0.0031);
  const inside = new Mesh(new PlaneGeometry(w - 0.006, h - 0.008), new MeshStandardMaterial({ color: 0xe6d8b8, roughness: 0.95, side: DoubleSide }));
  inside.position.set(w / 2, 0, -0.0002);
  inside.rotation.y = Math.PI;
  hinge.add(cover, face, inside);
  const spine = new Mesh(new CylinderGeometry(t / 2, t / 2, h, 12, 1, false, Math.PI, Math.PI), cloth);
  spine.position.set(-w / 2, 0, t / 2);
  spine.castShadow = true;
  g.add(back, block, leaf, hinge, spine);
  write(['']);
  return {
    id: 'book', object: g, zoom: 30, page, write, ...bookHold(),
    open: (k) => { hinge.rotation.y = -k * 2.8; },
  };
}

/** A handwritten letter on one sheet, lying face up: local +Z out of the writing, +Y its top. */
export function letter(lines: string[]): ItemSpec {
  const g = new Group();
  const [w, h] = [0.148, 0.205];
  const ink = painted(400, 554, (c) => {
    c.fillStyle = '#f1ead9';
    c.fillRect(0, 0, 400, 554);
    // Two old folds and a ring left by a cup.
    c.fillStyle = 'rgba(120,100,70,0.12)';
    c.fillRect(0, 183, 400, 2);
    c.fillRect(0, 368, 400, 2);
    c.strokeStyle = 'rgba(150,110,60,0.18)';
    c.lineWidth = 5;
    c.beginPath();
    c.arc(318, 470, 42, 0.4, 5.6);
    c.stroke();
    c.fillStyle = '#26364f';
    c.font = 'italic 25px "Snell Roundhand", "Segoe Script", "Bradley Hand", cursive';
    lines.forEach((l, i) => c.fillText(l, 34, 62 + i * 38));
  });
  // A gentle curl, as paper that has been folded keeps.
  const geo = new PlaneGeometry(w, h, 6, 12);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setZ(i, 0.0006 + Math.abs(Math.sin((y / h) * Math.PI * 1.5)) * 0.0025 + (p.getX(i) / w) ** 2 * 0.004);
  }
  geo.computeVertexNormals();
  const sheet = new Mesh(geo, new MeshStandardMaterial({ map: ink, roughness: 0.9, side: DoubleSide, envMapIntensity: 0.3 }));
  sheet.castShadow = true;
  sheet.receiveShadow = true;
  g.add(sheet);
  return {
    id: 'letter', object: g, zoom: 30, hand: 'R', shape: { kind: 'box', min: [-w / 2, -h / 2, 0], max: [w / 2, h / 2, 0.004] },
    main: grip([w / 2 - 0.02, -h / 2 + 0.03, 0.002], [-0.3, 1, 0], [0, 0, -1], 'plate', [0.5, -0.3, 0.8]),
    // The other hand from behind, as the framed photograph is held, so it does not lie over the writing.
    second: grip([-w / 2 + 0.012, -h / 2 + 0.05, -0.012], [0.7, 0.65, -0.12], [0.25, 0, 1], 'plate', [-0.8, -0.3, 0.6]),
    inspect: { right: 0, up: 0.02, forward: 0.34, pitch: -0.45 },
    carry: { right: 0.17, up: -0.16, forward: 0.25, pitch: -0.9 },
  };
}

/** Ginger tabby asleep in a curl. Breathes, and one ear moves now and then. */
export interface Cat { group: Group; update: (dt: number, now: number) => void; stroke: (k: number) => void; back: Vector3 }

export function cat(): Cat {
  const r = seeded(9);
  const fur = painted(512, 256, (c) => {
    c.fillStyle = '#b5622a';
    c.fillRect(0, 0, 512, 256);
    // The texture wraps round the body's long axis: u goes round, v runs head to tail.
    // Tabby stripes are broken rings across the back.
    for (let i = 0; i < 16; i++) {
      const y = 14 + i * 15 + r() * 6;
      for (let x = 0; x < 512; x += 10 + r() * 20) {
        if (r() < 0.25) continue;
        c.strokeStyle = `rgba(88,36,12,${0.35 + r() * 0.35})`;
        c.lineWidth = 3 + r() * 5;
        c.beginPath();
        c.moveTo(x, y + (r() - 0.5) * 4);
        c.lineTo(x + 12 + r() * 14, y + (r() - 0.5) * 6);
        c.stroke();
      }
    }
    // u = 0.25 is the top of the back, 0.75 the belly.
    const back = c.createLinearGradient(0, 0, 512, 0);
    back.addColorStop(0, 'rgba(240,200,150,0.2)');
    back.addColorStop(0.25, 'rgba(80,32,10,0.35)');
    back.addColorStop(0.5, 'rgba(240,200,150,0.2)');
    back.addColorStop(0.75, 'rgba(245,222,190,0.7)');
    back.addColorStop(1, 'rgba(240,200,150,0.2)');
    c.fillStyle = back;
    c.fillRect(0, 0, 512, 256);
    for (let i = 0; i < 6000; i++) { c.fillStyle = r() < 0.5 ? 'rgba(60,22,6,0.18)' : 'rgba(255,215,160,0.16)'; c.fillRect(r() * 512, r() * 256, 1, 2 + r() * 4); }
  });
  fur.wrapS = 1000;
  // Short strands for the light to catch.
  const strands = painted(256, 256, (c) => {
    c.fillStyle = '#808080';
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i++) { c.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.35)'; c.fillRect(r() * 256, r() * 256, 1, 3 + r() * 5); }
  });
  strands.colorSpace = '';
  strands.wrapS = strands.wrapT = 1000;
  strands.repeat.set(3, 2);
  const coat = new MeshPhysicalMaterial({ map: fur, bumpMap: strands, bumpScale: 1.5, roughness: 0.9, sheen: 1, sheenRoughness: 0.45, sheenColor: new Color(0xffc890), envMapIntensity: 0.3 });
  const pale = new MeshPhysicalMaterial({ color: 0xf0d8b8, bumpMap: strands, bumpScale: 1.2, roughness: 0.9, sheen: 1, sheenRoughness: 0.5, sheenColor: new Color(0xffe0c0) });
  const g = new Group();
  // Poles along the body's length, so the fur's stripes run across it.
  const along = new SphereGeometry(1, 40, 24).rotateZ(Math.PI / 2);
  const body = new Mesh(along, coat);
  body.scale.set(0.2, 0.1, 0.14);
  body.position.y = 0.085;
  body.rotation.y = 0.2;
  // The haunch rises a little at the back.
  const haunch = new Mesh(along, coat);
  haunch.scale.set(0.11, 0.095, 0.11);
  haunch.position.set(-0.1, 0.095, -0.015);
  const head = new Group();
  head.position.set(0.15, 0.085, 0.08);
  head.rotation.set(0.25, 0.55, -0.3);
  const skull = new Mesh(new SphereGeometry(1, 28, 20).rotateZ(Math.PI / 2), coat);
  skull.scale.set(0.066, 0.056, 0.06);
  const muzzle = new Mesh(new SphereGeometry(1, 18, 12), pale);
  muzzle.scale.set(0.03, 0.022, 0.028);
  muzzle.position.set(0.0, -0.018, 0.046);
  const ears: Mesh[] = [];
  for (const s of [-1, 1]) {
    const ear = new Mesh(new ConeGeometry(0.019, 0.034, 3), coat);
    ear.position.set(s * 0.034, 0.05, -0.008);
    ear.rotation.set(-0.2, 0, -s * 0.35);
    ears.push(ear);
    head.add(ear);
  }
  // Eyes shut: a dark line each.
  const lid = plain(0x2a1810, 0.6);
  for (const s of [-1, 1]) {
    const line = new Mesh(new TorusGeometry(0.009, 0.0016, 6, 12, Math.PI * 0.8), lid);
    line.position.set(s * 0.022, 0.006, 0.05);
    line.rotation.set(0.3, 0, Math.PI + 0.3 * s);
    head.add(line);
  }
  const nose = new Mesh(new SphereGeometry(0.006, 10, 8), plain(0xb06a5a, 0.5));
  nose.position.set(0, -0.006, 0.076);
  head.add(skull, muzzle, nose);
  // Tail wrapped round the front, tip over the nose.
  const tailCurve = new CatmullRomCurve3([[-0.18, 0.06, -0.04], [-0.19, 0.045, 0.06], [-0.1, 0.035, 0.13], [0.02, 0.035, 0.145], [0.1, 0.04, 0.13]].map(([x, y, z]) => new Vector3(x, y, z)));
  const tail = new Mesh(new TubeGeometry(tailCurve, 40, 0.019, 12), coat);
  // The tail narrows to its tip.
  const tp = tail.geometry.attributes.position;
  const tn = 41;
  for (let i = 0; i < tp.count; i++) {
    const k = Math.floor(i / 13) / (tn - 1);
    const centre = tailCurve.getPoint(Math.min(1, k));
    const f = 1 - 0.45 * k;
    tp.setXYZ(i, centre.x + (tp.getX(i) - centre.x) * f, centre.y + (tp.getY(i) - centre.y) * f, centre.z + (tp.getZ(i) - centre.z) * f);
  }
  tail.geometry.computeVertexNormals();
  const tip = new Mesh(new SphereGeometry(0.0105, 12, 8), coat);
  tip.position.copy(tailCurve.getPoint(1));
  const paws = new Mesh(new SphereGeometry(1, 16, 10), pale);
  paws.scale.set(0.035, 0.022, 0.03);
  paws.position.set(0.13, 0.025, 0.12);
  for (const m of [body, haunch, skull, muzzle, tail, tip, paws, ...ears]) { m.castShadow = true; m.receiveShadow = true; }
  g.add(body, haunch, head, tail, tip, paws);
  let twitch = 3;
  let flick = 0;
  let calm = 0;
  return {
    group: g,
    back: new Vector3(0, 0.19, 0),
    stroke: (k) => { calm = Math.max(calm, k); if (k > 0.2 && flick <= 0) flick = 0.3; },
    update: (dt, now) => {
      // Slow breaths, slower still while being stroked.
      const breath = Math.sin(now * (Math.PI * 2) / (3.2 + calm * 1.2));
      body.scale.set(0.2 * (1 + breath * 0.012), 0.1 * (1 + breath * 0.035), 0.14 * (1 + breath * 0.02));
      haunch.scale.y = 0.095 * (1 + breath * 0.02);
      calm = Math.max(0, calm - dt * 0.05);
      twitch -= dt;
      if (twitch < 0) { flick = 0.35; twitch = 5 + Math.random() * 9; }
      flick = Math.max(0, flick - dt);
      const k = flick > 0 ? Math.sin((flick / 0.35) * Math.PI * 2) : 0;
      ears[1].rotation.z = 0.35 + k * 0.35;
      ears[1].rotation.x = -0.2 - Math.abs(k) * 0.3;
      head.rotation.z = -0.35 + Math.sin(now * 0.4) * 0.01;
    },
  };
}

/** Old continents, coarse, in longitude and latitude. */
const LAND: [number, number][][] = [
  [[-168, 66], [-140, 70], [-95, 72], [-80, 63], [-60, 55], [-66, 45], [-76, 35], [-81, 25], [-97, 26], [-105, 20], [-92, 15], [-84, 9], [-79, 8], [-87, 14], [-105, 22], [-117, 32], [-124, 40], [-124, 48], [-135, 58], [-152, 59], [-165, 60]],
  [[-79, 8], [-72, 12], [-60, 10], [-50, 0], [-35, -6], [-39, -15], [-48, -26], [-58, -35], [-65, -42], [-68, -54], [-74, -48], [-71, -30], [-70, -18], [-80, -6], [-80, 2]],
  [[-17, 21], [-10, 35], [10, 37], [32, 31], [43, 12], [51, 11], [40, -15], [35, -25], [20, -35], [12, -18], [9, 4], [-8, 5], [-17, 14]],
  [[-10, 36], [-9, 43], [-2, 48], [-5, 58], [5, 61], [10, 64], [25, 71], [60, 70], [100, 78], [140, 72], [180, 68], [170, 60], [140, 55], [130, 42], [122, 30], [110, 20], [105, 10], [100, 14], [95, 17], [80, 15], [77, 8], [72, 20], [60, 25], [50, 30], [35, 36], [26, 40], [12, 44], [3, 43]],
  [[114, -22], [122, -18], [131, -12], [142, -11], [146, -19], [153, -26], [150, -37], [140, -38], [131, -32], [115, -34]],
  [[-55, 60], [-45, 60], [-22, 70], [-20, 80], [-40, 83], [-62, 80], [-70, 76]],
  [[-180, -78], [-120, -74], [-60, -66], [0, -70], [60, -67], [120, -66], [180, -78], [180, -90], [-180, -90]],
  [[-8, 50], [-5, 58], [1, 52]],
  [[130, 31], [141, 38], [142, 44], [138, 36]],
  [[44, -16], [50, -14], [47, -25], [44, -22]],
];

/** A library globe on a turned wooden stand. Spin it with `turn`. */
export interface Globe { group: Group; ball: Group; spin: number; update: (dt: number) => void; centre: Vector3 }

export function globe(wood: MeshStandardMaterial, brass: MeshStandardMaterial): Globe {
  const map = painted(1024, 512, (c) => {
    const sea = c.createLinearGradient(0, 0, 0, 512);
    sea.addColorStop(0, '#9fae98');
    sea.addColorStop(0.5, '#b7bfa2');
    sea.addColorStop(1, '#9fae98');
    c.fillStyle = sea;
    c.fillRect(0, 0, 1024, 512);
    const px = (lon: number): number => ((lon + 180) / 360) * 1024;
    const py = (lat: number): number => ((90 - lat) / 180) * 512;
    c.strokeStyle = 'rgba(80,70,50,0.35)';
    c.lineWidth = 1;
    for (let lon = -180; lon <= 180; lon += 15) { c.beginPath(); c.moveTo(px(lon), 0); c.lineTo(px(lon), 512); c.stroke(); }
    for (let lat = -75; lat <= 75; lat += 15) { c.beginPath(); c.moveTo(0, py(lat)); c.lineTo(1024, py(lat)); c.stroke(); }
    const tints = ['#d9c08e', '#d6a989', '#c9c78f', '#e0b97c', '#cfa77e', '#efe6d0', '#efe8db', '#d9c08e', '#d6a989', '#cfa77e'];
    LAND.forEach((poly, i) => {
      c.beginPath();
      poly.forEach(([lon, lat], k) => (k ? c.lineTo(px(lon), py(lat)) : c.moveTo(px(lon), py(lat))));
      c.closePath();
      c.fillStyle = tints[i];
      c.fill();
      c.strokeStyle = 'rgba(90,60,30,0.7)';
      c.lineWidth = 2;
      c.stroke();
    });
    c.fillStyle = 'rgba(70,50,30,0.6)';
    c.font = 'italic 16px Georgia, serif';
    c.fillText('OCEANUS ATLANTICUS', px(-48), py(28));
    c.fillText('MARE PACIFICUM', px(-150), py(-10));
    c.fillText('MARE INDICUM', px(68), py(-20));
    // Age: varnish yellowed unevenly.
    const r = seeded(4);
    for (let i = 0; i < 60; i++) { c.fillStyle = `rgba(120,80,30,${r() * 0.06})`; c.beginPath(); c.arc(r() * 1024, r() * 512, 10 + r() * 50, 0, 7); c.fill(); }
  });
  map.colorSpace = SRGBColorSpace;
  const group = new Group();
  // Tripod legs, a turned column, the horizon ring and the brass meridian.
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = slab(0.035, 0.42, 0.03, wood, 0.008);
    leg.position.set(Math.cos(a) * 0.12, 0.2, Math.sin(a) * 0.12);
    leg.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35);
    group.add(leg);
  }
  const column = new Mesh(new LatheGeometry([[0, 0], [0.05, 0], [0.04, 0.05], [0.025, 0.1], [0.03, 0.2], [0.022, 0.28], [0.04, 0.32], [0, 0.33]].map(([x, y]) => new Vector2(x, y)), 24), wood);
  column.position.y = 0.36;
  const ring = new Mesh(new TorusGeometry(0.29, 0.018, 8, 64), wood);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.96;
  const halfRing = new Mesh(new TorusGeometry(0.272, 0.006, 6, 64, Math.PI * 1.2), brass);
  const centre = new Vector3(0, 0.96, 0);
  const tilt = new Group();
  tilt.position.copy(centre);
  tilt.rotation.z = 0.41;
  halfRing.rotation.z = -Math.PI * 0.6 + Math.PI / 2;
  tilt.add(halfRing);
  const ball = new Group();
  const sphere = new Mesh(new SphereGeometry(0.26, 64, 40), new MeshStandardMaterial({ map, roughness: 0.38, envMapIntensity: 0.7 }));
  ball.add(sphere);
  tilt.add(ball);
  // Supports from the column up to the ring.
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const s = rod(0.008, 0.34, wood);
    s.position.set(Math.cos(a) * 0.17, 0.82, Math.sin(a) * 0.17);
    s.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
    group.add(s);
  }
  for (const m of [column, ring, sphere]) { m.castShadow = true; m.receiveShadow = true; }
  group.add(column, ring, tilt);
  const g: Globe = {
    group, ball, spin: 0, centre,
    update: (dt) => {
      ball.rotation.y += g.spin * dt;
      // Bearings in an old stand: it slows quickly.
      g.spin *= Math.exp(-dt * 0.7);
    },
  };
  return g;
}

/** A library ladder that hooks on a brass rail and rolls on two wheels. Leans toward -Z of its own space. */
export function ladder(height: number, wood: MeshStandardMaterial, brass: MeshStandardMaterial): Group {
  const g = new Group();
  const lean = 0.26;
  const len = height / Math.cos(lean);
  const frame = new Group();
  frame.rotation.x = -lean;
  for (const s of [-1, 1]) frame.add(at(slab(0.04, len, 0.06, wood, 0.008), s * 0.22, len / 2, 0));
  for (let y = 0.28; y < len - 0.2; y += 0.28) {
    frame.add(at(slab(0.44, 0.03, 0.09, wood, 0.006), 0, y, 0.01));
  }
  // Hooks over the rail at the top, wheels at the foot.
  for (const s of [-1, 1]) {
    const hook = new Mesh(new TorusGeometry(0.03, 0.007, 6, 16, Math.PI), brass);
    hook.position.set(s * 0.22, len + 0.01, -0.02);
    hook.rotation.y = Math.PI / 2;
    frame.add(hook);
    const wheel = new Mesh(new CylinderGeometry(0.035, 0.035, 0.02, 20), plain(0x2a2622, 0.5, 0.4));
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(s * 0.22, 0.035, 0);
    g.add(wheel);
  }
  frame.traverse((o) => { if ((o as Mesh).isMesh) (o as Mesh).castShadow = true; });
  g.add(frame);
  return g;
}

/** A brass push bell on a turned black base. */
export function counterBell(brass: MeshStandardMaterial): Group {
  const g = new Group();
  const base = new Mesh(new CylinderGeometry(0.045, 0.05, 0.022, 32), plain(0x1a1715, 0.4, 0.2));
  base.position.y = 0.011;
  const dome = new Mesh(new SphereGeometry(0.042, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), brass);
  dome.position.y = 0.022;
  dome.scale.y = 0.85;
  const knob = rod(0.004, 0.022, brass);
  knob.position.y = 0.068;
  const cap = new Mesh(new SphereGeometry(0.007, 12, 8), brass);
  cap.position.y = 0.08;
  for (const m of [base, dome]) { m.castShadow = true; m.receiveShadow = true; }
  g.add(base, dome, knob, cap);
  return g;
}

/** A standard lamp: weighted base, slim pole and a pleated drum shade that glows. */
export function floorLamp(brass: MeshStandardMaterial, glow: MeshStandardMaterial): Group {
  const g = new Group();
  const base = new Mesh(new CylinderGeometry(0.13, 0.15, 0.03, 32), brass);
  base.position.y = 0.015;
  const pole = rod(0.011, 1.38, brass);
  pole.position.y = 0.72;
  const shade = new Mesh(new CylinderGeometry(0.15, 0.21, 0.26, 40, 1, true), glow);
  shade.position.y = 1.5;
  const chain = rod(0.0015, 0.16, plain(0x9a8350, 0.4, 1));
  chain.position.set(0.04, 1.32, 0);
  g.add(base, pole, shade, chain);
  base.castShadow = true;
  pole.castShadow = true;
  return g;
}

/**
 * The far side of High Street from a shop window: the market square with its trees, a café
 * terrace and stalls, the roofs of Quay Road behind. The bottom edge is the far kerb.
 */
export function streetView(hour: 'golden' | 'night' | 'late'): CanvasTexture {
  const r = seeded(17);
  const W = 1536;
  const H = 640;
  return painted(W, H, (c) => {
    const day = hour === 'golden';
    const late = hour === 'late';
    const sky = c.createLinearGradient(0, 0, 0, H * 0.75);
    sky.addColorStop(0, day ? '#7f9cbc' : '#060a16');
    sky.addColorStop(0.7, day ? '#e9c18f' : late ? '#0d1426' : '#18233d');
    sky.addColorStop(1, day ? '#f6d2a0' : late ? '#141b2c' : '#2a3350');
    c.fillStyle = sky;
    c.fillRect(0, 0, W, H);
    const base = H * 0.96;
    // Houses along Quay Road beyond the square, roofs against the sky.
    let x = -20;
    while (x < W) {
      const w = 90 + r() * 80;
      const h = 150 + r() * 70;
      const tone = day ? ['#c9a27a', '#b88f6c', '#d3b48c', '#a98a74', '#c49a7a'][Math.floor(r() * 5)] : late ? '#0c0d12' : '#14141c';
      c.fillStyle = tone;
      c.fillRect(x, base - h - 120, w, h + 120);
      c.fillStyle = day ? '#6b4a3e' : '#0a0a0e';
      c.beginPath(); c.moveTo(x - 4, base - h - 120); c.lineTo(x + w / 2, base - h - 150 - r() * 20); c.lineTo(x + w + 4, base - h - 120); c.fill();
      for (let row = 0; row < 3; row++) for (let k = 0; k < Math.floor(w / 34); k++) {
        const lit = !day && r() < (late ? 0.15 : 0.45);
        c.fillStyle = day ? 'rgba(70,60,60,0.55)' : lit ? '#f0c27a' : '#1d1c24';
        c.fillRect(x + 10 + k * 34, base - h - 100 + row * 52, 16, 26);
      }
      x += w + 2;
    }
    // Light on the far houses: the low sun from the west.
    if (day) {
      const g = c.createLinearGradient(0, 0, W, 0);
      g.addColorStop(0, 'rgba(255,170,90,0.35)');
      g.addColorStop(1, 'rgba(255,200,140,0.05)');
      c.fillStyle = g;
      c.fillRect(0, 0, W, base - 120);
    }
    // The square itself: paving running back, a few figures, stalls with striped awnings.
    c.fillStyle = day ? '#b9a58c' : '#1f1d22';
    c.fillRect(0, base - 120, W, 130);
    for (let i = 0; i < 6; i++) {
      const sx = 120 + i * 230 + r() * 60;
      const stripe = ['#a8413a', '#2f6a74', '#c7a23c'][i % 3];
      for (let k = 0; k < 6; k++) { c.fillStyle = k % 2 ? '#efe6d2' : stripe; c.fillRect(sx + k * 16, base - 112, 16, 22); }
      c.fillStyle = day ? '#6a5040' : '#121115';
      c.fillRect(sx + 4, base - 90, 88, 50);
    }
    // The café terrace: parasols and little tables.
    for (let i = 0; i < 4; i++) {
      const px = 980 + i * 95;
      c.fillStyle = day ? '#e8dcc4' : '#3a3530';
      c.beginPath(); c.moveTo(px - 42, base - 90); c.lineTo(px, base - 118); c.lineTo(px + 42, base - 90); c.fill();
      c.fillStyle = day ? '#5a4a3a' : '#0e0e12';
      c.fillRect(px - 2, base - 90, 4, 60);
    }
    for (let i = 0; i < 9; i++) {
      const fx = r() * W;
      c.fillStyle = day ? 'rgba(60,50,50,0.8)' : 'rgba(10,10,14,0.9)';
      c.fillRect(fx, base - 52 - r() * 10, 10, 40);
      c.beginPath(); c.arc(fx + 5, base - 58, 6, 0, 7); c.fill();
    }
    // Plane trees in front, their canopies broken and dappled.
    for (let i = 0; i < 6; i++) {
      const tx = 60 + i * 280 + r() * 50;
      c.fillStyle = day ? '#4a4030' : '#0a0b0c';
      c.fillRect(tx - 7, base - 230, 14, 230);
      for (let k = 0; k < 26; k++) {
        c.fillStyle = day ? `rgba(${70 + r() * 40},${90 + r() * 30},${40 + r() * 20},0.9)` : `rgba(${8 + r() * 10},${12 + r() * 10},${10},0.95)`;
        c.beginPath(); c.ellipse(tx + (r() - 0.5) * 150, base - 260 + (r() - 0.5) * 110, 26 + r() * 30, 20 + r() * 24, r() * 3, 0, 7); c.fill();
      }
      if (day) { c.fillStyle = 'rgba(255,200,120,0.25)'; c.beginPath(); c.ellipse(tx - 30, base - 290, 50, 40, 0, 0, 7); c.fill(); }
    }
    // Lamp posts, lit after dark, with a glow that spills.
    for (const lx of [300, 760, 1240]) {
      c.fillStyle = day ? '#2a2a2a' : '#08080a';
      c.fillRect(lx - 3, base - 210, 6, 210);
      if (!day) {
        const g = c.createRadialGradient(lx, base - 214, 2, lx, base - 214, 120);
        g.addColorStop(0, 'rgba(255,210,150,1)');
        g.addColorStop(0.15, 'rgba(255,180,100,0.6)');
        g.addColorStop(1, 'rgba(255,160,80,0)');
        c.fillStyle = g;
        c.fillRect(lx - 120, base - 334, 240, 240);
        c.fillStyle = 'rgba(255,170,90,0.18)';
        c.beginPath(); c.ellipse(lx, base - 10, 150, 26, 0, 0, 7); c.fill();
      }
    }
    // The far pavement and its kerb.
    c.fillStyle = day ? '#a89a88' : '#1a1a1e';
    c.fillRect(0, base, W, H - base);
    c.fillStyle = day ? '#d4c8b4' : '#2a2a2e';
    c.fillRect(0, H - 6, W, 6);
    // A little softness, as things across a road are slightly out of focus.
    c.filter = 'blur(2px)';
    c.drawImage(c.canvas, 0, 0);
    c.filter = 'none';
  });
}
