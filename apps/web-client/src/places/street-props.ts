import {
  BoxGeometry, BufferGeometry, CanvasTexture, CircleGeometry, Color, CustomBlending, CylinderGeometry, DoubleSide, RingGeometry, Float32BufferAttribute, Group, Mesh,
  MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, PointLight, RepeatWrapping, TorusGeometry,
  Vector2, Vector3, type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { WetGround } from '../render/wet-ground';
import type { CollisionWorld } from '../world/collision';
import { at, plain, slab, type Kit } from '../world/kit';
import { painted, seeded } from '../world/models';
import { L } from './street-set';

export const HAND = '"Bradley Hand", "Segoe Print", "Comic Sans MS", cursive';
export const SIGN = '"Avenir Next Condensed", "Arial Narrow", "Helvetica Neue", sans-serif';

/** A flat picture with a little gloss, e.g. a poster behind glass. */
export function picture(t: CanvasTexture, w: number, h: number, options: { roughness?: number; glow?: number } = {}): Mesh {
  const m = new MeshStandardMaterial({ map: t, roughness: options.roughness ?? 0.6, envMapIntensity: 0.35 });
  if (options.glow) { m.emissive.set(0xffffff); m.emissiveMap = t; m.emissiveIntensity = options.glow; }
  const mesh = new Mesh(new PlaneGeometry(w, h), m);
  mesh.receiveShadow = true;
  return mesh;
}

export interface Shelter {
  group: Group;
  /** World point at the centre of the route map. */
  map: Vector3;
  /** Route line on the map, in world space, from first stop down to the sticker. */
  route: Vector3[];
  benchCorner: Vector3;
  benchTop: number;
  drips: [Vector3, Vector3][];
  light: PointLight;
  glow: MeshStandardMaterial;
}

const STOPS = ['Harbor Street', 'Fish Market', 'Customs House', 'Lantern Bridge', 'Rope Walk', 'North Quay', 'Saltmarsh Lane'];

/** The route map: a line of stops whose last stop has been stickered over this morning. */
function routeMap(): { texture: CanvasTexture; line: Vector2[] } {
  const W = 700;
  const H = 1000;
  const line: Vector2[] = [];
  const texture = painted(W, H, (c) => {
    c.fillStyle = '#eef0ea';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#1f3d5c';
    c.fillRect(0, 0, W, 150);
    c.fillStyle = '#ffffff';
    c.font = `700 74px ${SIGN}`;
    c.fillText('7', 44, 104);
    c.font = `600 40px ${SIGN}`;
    c.fillText('Harbour Loop', 120, 74);
    c.font = `400 28px ${SIGN}`;
    c.fillText('Evenings · every 20 min · last bus 23:10', 120, 116);
    c.strokeStyle = '#d7792b';
    c.lineWidth = 16;
    c.lineCap = 'round';
    c.beginPath();
    STOPS.forEach((_, i) => {
      const x = 120 + Math.sin(i * 1.3) * 26;
      const y = 230 + i * 112;
      line.push(new Vector2(x / W, 1 - y / H));
      if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
    });
    c.stroke();
    STOPS.forEach((name, i) => {
      const p = line[i];
      const x = p.x * W;
      const y = (1 - p.y) * H;
      c.fillStyle = '#ffffff';
      c.strokeStyle = '#1f3d5c';
      c.lineWidth = 6;
      c.beginPath();
      c.arc(x, y, i === 0 ? 20 : 14, 0, 7);
      c.fill();
      c.stroke();
      c.fillStyle = '#1f2a33';
      c.font = `${i === 0 ? 700 : 500} 38px ${SIGN}`;
      c.fillText(name, 190, y + 13);
      c.font = `400 24px ${SIGN}`;
      c.fillStyle = '#6a737a';
      c.fillText(`${i * 3 + 2} min`, 560, y + 10);
    });
    c.fillStyle = '#1f3d5c';
    c.font = `400 22px ${SIGN}`;
    c.fillText('You are here: Harbor Street (stop A)', 44, H - 40);
  });
  return { texture, line };
}

/** Fresh paper sticker covering the last stop, slightly crooked. */
function sticker(): CanvasTexture {
  return painted(420, 150, (c) => {
    c.fillStyle = '#f4d23c';
    c.fillRect(0, 0, 420, 150);
    c.fillStyle = '#1b1b1b';
    c.font = `700 40px ${SIGN}`;
    c.fillText('Saltmarsh Lane', 22, 56);
    c.font = `500 28px ${SIGN}`;
    c.fillText('now from stop B, opposite ➔', 22, 104);
    c.font = `400 20px ${SIGN}`;
    c.fillText('from today', 22, 136);
  });
}

/**
 * Glass and steel bus shelter in its own frame: the open side faces +Z, the back panel
 * is at z = -depth / 2, and it spans x from -len / 2 to len / 2.
 */
export async function shelter(kit: Kit, options: { len: number; depth: number; map: boolean; stop: string; bench: boolean }): Promise<Shelter> {
  const g = new Group();
  const { len, depth } = options;
  const H = 2.35;
  const steel = plain(0x3c4246, 0.35, 0.8);
  const pane = new MeshPhysicalMaterial({ color: 0xdfe9ee, roughness: 0.05, transparent: true, opacity: 0.13, envMapIntensity: 1.5, side: DoubleSide, depthWrite: false });
  const frost = new MeshStandardMaterial({ color: 0xc9d4d8, roughness: 0.5, transparent: true, opacity: 0.35, side: DoubleSide, depthWrite: false });
  const glass = (w: number, h: number): Mesh => {
    const mesh = new Mesh(new PlaneGeometry(w, h), pane);
    // A frosted band at eye height so people notice the glass.
    const band = new Mesh(new PlaneGeometry(w, 0.1), frost);
    band.position.set(0, 0.25, 0.002);
    mesh.add(band);
    return mesh;
  };
  // Posts, back rails and the panels between them.
  const zb = -depth / 2;
  for (const x of [-len / 2, 0, len / 2]) g.add(at(slab(0.07, H, 0.07, steel, 0.01), x, H / 2, zb));
  for (const x of [-len / 2, len / 2]) g.add(at(slab(0.07, H, 0.07, steel, 0.01), x, H / 2, zb + depth * 0.62));
  for (const y of [0.12, 2.12]) g.add(at(slab(len, 0.05, 0.05, steel, 0.008), 0, y, zb));
  for (const side of [-1, 0]) g.add(at(glass(len / 2 - 0.07, 2.0), side * (len / 2) + len / 4, 1.12, zb));
  for (const side of [-1, 1]) {
    const p = glass(depth * 0.62 - 0.07, 2.0);
    p.rotation.y = Math.PI / 2;
    g.add(at(p, (side * len) / 2, 1.12, zb + depth * 0.31));
    for (const y of [0.12, 2.12]) g.add(at(slab(0.05, 0.05, depth * 0.62, steel, 0.008), (side * len) / 2, y, zb + depth * 0.31));
  }
  // Roof: a shallow steel tray with a lit strip underneath.
  const roof = slab(len + 0.3, 0.07, depth + 0.25, steel, 0.02);
  g.add(at(roof, 0, H + 0.035, 0.02));
  const glow = new MeshStandardMaterial({ color: 0x000000, emissive: 0xfff1dc, emissiveIntensity: 1.4 });
  g.add(at(slab(len - 0.3, 0.02, 0.08, glow, 0.005), 0, H - 0.012, zb + 0.35));
  // Fascia with the stop name, readable from the road.
  const fascia = picture(painted(900, 90, (c) => {
    c.fillStyle = '#1f3d5c';
    c.fillRect(0, 0, 900, 90);
    c.fillStyle = '#f2f2ee';
    c.font = `600 50px ${SIGN}`;
    c.fillText(options.stop, 26, 64);
    c.font = `700 52px ${SIGN}`;
    c.fillText('7', 840, 66);
  }), len + 0.2, 0.2, { glow: 0.6 });
  g.add(at(fascia, 0, H + 0.0, depth / 2 + 0.15));

  let benchCorner = new Vector3();
  let benchTop = 0.45;
  if (options.bench) {
    const bench = await kit.put(g, 'painted_wooden_bench', -len / 4, 0, zb + 0.32);
    bench.scale.setScalar(0.95);
    benchTop = 0.45;
    benchCorner = new Vector3(-len / 4 + 0.53, benchTop, zb + 0.32 + 0.2);
    // Where waiting hands rest, the paint is worn back to smooth, glossy wood.
    const worn = new MeshStandardMaterial({ map: painted(128, 128, (c) => {
      const grd = c.createRadialGradient(80, 70, 4, 70, 64, 64);
      grd.addColorStop(0, 'rgba(150,104,62,1)');
      grd.addColorStop(0.6, 'rgba(120,84,52,0.8)');
      grd.addColorStop(1, 'rgba(120,84,52,0)');
      c.fillStyle = grd;
      c.fillRect(0, 0, 128, 128);
    }), transparent: true, roughness: 0.22, envMapIntensity: 0.9, depthWrite: false });
    const patch = new Mesh(new PlaneGeometry(0.2, 0.2), worn);
    patch.rotation.x = -Math.PI / 2;
    patch.position.copy(benchCorner).add(new Vector3(-0.06, 0.004, -0.06));
    g.add(patch);
  }

  const route: Vector3[] = [];
  const map = new Vector3();
  if (options.map) {
    // Framed map on the outside of the east end panel, facing +X along the pavement.
    const { texture, line } = routeMap();
    const [mw, mh] = [0.62, 0.88];
    const mx = -len / 2 - 0.045;
    const mz = zb + depth * 0.31;
    const my = 1.32;
    const frame = new Group();
    frame.add(at(slab(0.04, mh + 0.08, mw + 0.08, steel, 0.01), 0, 0, 0));
    const face = picture(texture, mw, mh, { roughness: 0.35, glow: 0.18 });
    face.rotation.y = -Math.PI / 2;
    face.position.x = -0.021;
    frame.add(face);
    const tag = picture(sticker(), 0.36, 0.13, { roughness: 0.75 });
    tag.rotation.set(0, -Math.PI / 2, 0.035);
    const last = line[line.length - 1];
    tag.position.set(-0.024, (last.y - 0.5) * mh - 0.008, 0.07 * mw);
    frame.add(tag);
    const cover = new Mesh(new PlaneGeometry(mw, mh), new MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.04, transparent: true, opacity: 0.08, envMapIntensity: 1.2 }));
    cover.rotation.y = -Math.PI / 2;
    cover.position.x = -0.03;
    frame.add(cover);
    g.add(at(frame, mx, my, mz));
    map.set(mx - 0.03, my, mz);
    // The face looks along -X, so its u axis runs toward +Z.
    for (const p of line) route.push(new Vector3(mx - 0.034, my + (p.y - 0.5) * mh, mz + (p.x - 0.5) * mw));
  }
  const light = new PointLight(0xffeedd, 1.3, 4.5, 1.6);
  light.position.set(0, H - 0.25, zb + 0.4);
  g.add(light);
  const drips: [Vector3, Vector3][] = [[new Vector3(-len / 2 - 0.15, H, depth / 2 + 0.14), new Vector3(len / 2 + 0.15, H, depth / 2 + 0.14)]];
  return { group: g, map, route, benchCorner, benchTop, drips, light, glow };
}

/** Bus stop flag on a pole. */
export function stopFlag(stop: string, letter: string): Group {
  const g = new Group();
  const steel = plain(0x30353a, 0.4, 0.7);
  const pole = new Mesh(new CylinderGeometry(0.035, 0.04, 2.9, 12), steel);
  pole.position.y = 1.45;
  pole.castShadow = true;
  g.add(pole);
  const flag = painted(256, 360, (c) => {
    c.fillStyle = '#f4f4ef';
    c.fillRect(0, 0, 256, 360);
    c.fillStyle = '#c8322b';
    c.beginPath();
    c.arc(128, 92, 70, 0, 7);
    c.fill();
    c.fillStyle = '#ffffff';
    c.font = `700 64px ${SIGN}`;
    c.textAlign = 'center';
    c.fillText(letter, 128, 116);
    c.fillStyle = '#1f3d5c';
    c.fillRect(0, 190, 256, 170);
    c.fillStyle = '#ffffff';
    c.font = `600 34px ${SIGN}`;
    c.fillText(stop, 128, 238);
    c.font = `700 70px ${SIGN}`;
    c.fillText('7', 128, 328);
  });
  const sign = picture(flag, 0.34, 0.48, { roughness: 0.4, glow: 0.25 });
  sign.position.set(0, 2.55, 0.035);
  const back = sign.clone();
  back.rotation.y = Math.PI;
  back.position.z = -0.035;
  g.add(sign, back, at(slab(0.36, 0.5, 0.06, steel, 0.01), 0, 2.55, 0));
  return g;
}

export interface Shopfront {
  group: Group;
  light: PointLight;
  glow: MeshStandardMaterial[];
}

/**
 * A traditional shopfront in its own frame, facing +Z, spanning x 0..width, with a
 * shallow lit room behind the glass.
 */
export function shopfront(o: {
  width: number; name: string; nameFont?: string; fascia: string; letters: string; paint: number;
  door: [number, number]; light: number; inside: CanvasTexture | ((width: number, deep: number) => Group); floor?: number; lightLevel?: number;
  /** A glazed door in the doorway; leave it out where the door is built separately. */
  leaf?: boolean;
}): Shopfront {
  const g = new Group();
  const W = o.width;
  const paint = plain(o.paint, 0.42, 0, { envMapIntensity: 0.7 });
  const glow: MeshStandardMaterial[] = [];
  // Room behind the glass: a real one, or a painted backdrop in a shallow box.
  const deep = 1.9;
  if (typeof o.inside === 'function') g.add(o.inside(W, deep));
  else {
    const backdrop = new MeshStandardMaterial({ map: o.inside, emissive: 0xffffff, emissiveMap: o.inside, emissiveIntensity: o.lightLevel ?? 0.9, roughness: 0.9 });
    glow.push(backdrop);
    g.add(at(picture(o.inside, W - 0.2, 2.6), W / 2, 1.4, -deep));
    (g.children[g.children.length - 1] as Mesh).material = backdrop;
    const floorM = plain(o.floor ?? 0x6b4a36, 0.55);
    g.add(at(slab(W - 0.1, 0.04, deep, floorM, 0.005), W / 2, 0.36, -deep / 2));
    const ceiling = new MeshStandardMaterial({ color: 0x3a2a20, emissive: o.light, emissiveIntensity: 0.25, roughness: 0.9 });
    g.add(at(slab(W - 0.1, 0.04, deep, ceiling, 0.005), W / 2, 2.82, -deep / 2));
    for (const x of [0.05, W - 0.05]) g.add(at(slab(0.06, 2.5, deep, floorM, 0.005), x, 1.6, -deep / 2));
  }
  // Frame: pilasters, stall riser, transom, fascia with the name.
  for (const x of [0.12, W - 0.12]) g.add(at(slab(0.24, 3.05, 0.14, paint, 0.02), x, 1.52, 0.05));
  for (const [a, b] of [[0, o.door[0]], [o.door[1], W]]) if (b - a > 0.05) g.add(at(slab(b - a, 0.38, 0.1, paint, 0.02), (a + b) / 2, 0.19, 0.02));
  g.add(at(slab(W, 0.08, 0.16, paint, 0.02), W / 2, 2.36, 0.04));
  g.add(at(slab(W + 0.1, 0.5, 0.18, paint, 0.03), W / 2, 2.78, 0.09));
  const letters = painted(1024, 128, (c) => {
    c.fillStyle = o.fascia;
    c.fillRect(0, 0, 1024, 128);
    c.fillStyle = o.letters;
    c.font = o.nameFont ?? `500 72px Georgia, "Times New Roman", serif`;
    c.textAlign = 'center';
    c.fillText(o.name, 512, 90);
  });
  letters.anisotropy = 8;
  g.add(at(picture(letters, W - 0.3, 0.38, { roughness: 0.35, glow: 0.35 }), W / 2, 2.78, 0.185));
  // Mullions and the door opening.
  const [d0, d1] = o.door;
  for (const x of [d0, d1]) g.add(at(slab(0.09, 2.3, 0.1, paint, 0.01), x, 1.15, 0.0));
  for (const x of [d0 / 2, (d1 + W) / 2]) if (x > 0.7 && x < W - 0.7) g.add(at(slab(0.05, 1.95, 0.06, paint, 0.01), x, 1.36, 0.0));
  const glass = clearGlass();
  for (const [a, b] of [[0.24, d0 - 0.045], [d1 + 0.045, W - 0.24]]) if (b - a > 0.05) g.add(at(new Mesh(new PlaneGeometry(b - a, 1.95), glass), (a + b) / 2, 1.36, 0.0));
  // A stone step up to the shop floor, and the door itself: panelled below, glazed above.
  g.add(at(slab(d1 - d0 + 0.02, 0.372, 0.34, plain(0x6d6a64, 0.7), 0.012), (d0 + d1) / 2, 0.186, -0.12));
  if (o.leaf ?? true) {
    const dw = d1 - d0 - 0.1;
    const leaf = new Group();
    leaf.add(at(slab(dw, 0.12, 0.05, paint, 0.01), 0, 0.42, 0), at(slab(dw, 0.1, 0.05, paint, 0.01), 0, 2.27, 0));
    for (const x of [-dw / 2 + 0.05, dw / 2 - 0.05]) leaf.add(at(slab(0.1, 1.95, 0.05, paint, 0.01), x, 1.34, 0));
    leaf.add(at(slab(dw - 0.1, 0.5, 0.04, paint, 0.01), 0, 0.73, 0), at(slab(dw - 0.1, 0.06, 0.05, paint, 0.01), 0, 1.01, 0));
    leaf.add(at(new Mesh(new PlaneGeometry(dw - 0.2, 1.2), glass), 0, 1.64, 0.005));
    leaf.add(at(slab(0.02, 0.22, 0.03, plain(0xb08a4a, 0.3, 1), 0.008), dw / 2 - 0.12, 1.08, 0.05));
    g.add(at(leaf, (d0 + d1) / 2, 0, -0.06));
  }
  const light = new PointLight(o.light, 4, 6.5, 1.6);
  light.position.set(W / 2, 2.0, 0.6);
  g.add(light);
  // Flush with the building line, behind the lamps: nothing here throws a shadow worth drawing.
  g.traverse((m) => { m.castShadow = false; });
  return { group: g, light, glow };
}

/**
 * Shop glass that is properly clear: it lets the room through untouched head-on and
 * only reflects, more and more, toward grazing angles.
 */
export function clearGlass(tint = 0x000000): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: tint, roughness: 0.04, metalness: 0, envMapIntensity: 1.1, transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
      float clearView = clamp( dot( normalize( vViewPosition ), normal ), 0.0, 1.0 );
      float clearEdge = pow( 1.0 - clearView, 4.0 );
      gl_FragColor = vec4( outgoingLight * ( 0.35 + 0.65 * clearEdge ), 0.03 + 0.4 * clearEdge );`);
  };
  m.customProgramCacheKey = () => 'clear-glass';
  return m;
}

interface Lamp { at: Vector3; color: Color }

/**
 * Builds a shop interior from boxes lit once, per vertex, by the room's own lamps, so a
 * shelf of a thousand books is one batch that costs no lighting at all to draw.
 */
class Room {
  private readonly parts: BufferGeometry[] = [];
  private readonly glow: BufferGeometry[] = [];
  private readonly tiles: BufferGeometry[] = [];

  constructor(private readonly lamps: Lamp[], private readonly ambient: Color) {}

  private light(g: BufferGeometry, colour: Color): void {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const out = new Float32Array(p.count * 3);
    const at = new Vector3();
    const nn = new Vector3();
    const d = new Vector3();
    const sum = new Color();
    const part = new Color();
    for (let i = 0; i < p.count; i++) {
      at.fromBufferAttribute(p, i);
      nn.fromBufferAttribute(n, i);
      sum.copy(this.ambient).multiplyScalar(0.6 + 0.4 * Math.max(nn.y, 0));
      for (const l of this.lamps) {
        d.subVectors(l.at, at);
        const r2 = d.lengthSq();
        const lambert = Math.max(nn.dot(d.normalize()) * 0.8 + 0.2, 0);
        sum.add(part.copy(l.color).multiplyScalar(lambert / (1 + r2 * 1.6)));
      }
      out.set([colour.r * sum.r, colour.g * sum.g, colour.b * sum.b], i * 3);
    }
    g.setAttribute('color', new Float32BufferAttribute(out, 3));
  }

  /** Add a geometry already placed in the shop's frame. */
  add(g: BufferGeometry, colour: number | Color, into: 'lit' | 'glow' | 'tiles' = 'lit'): void {
    const s = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(s.attributes)) if (k !== 'position' && k !== 'normal' && (k !== 'uv' || into !== 'tiles')) s.deleteAttribute(k);
    const c = colour instanceof Color ? colour : new Color(colour);
    if (into === 'glow') {
      const a = new Float32Array(s.attributes.position.count * 3);
      for (let i = 0; i < a.length; i += 3) a.set([c.r, c.g, c.b], i);
      s.setAttribute('color', new Float32BufferAttribute(a, 3));
    } else this.light(s, c);
    (into === 'glow' ? this.glow : into === 'tiles' ? this.tiles : this.parts).push(s);
  }

  box(w: number, h: number, d: number, x: number, y: number, z: number, colour: number | Color): void {
    this.add(new BoxGeometry(w, h, d).translate(x, y, z), colour);
  }

  /** A flat surface split finely enough that the lamp pools show on it. */
  plane(w: number, h: number, x: number, y: number, z: number, rx: number, ry: number, colour: number, into: 'lit' | 'tiles' = 'lit'): void {
    const g = new PlaneGeometry(w, h, Math.ceil(w * 6), Math.ceil(h * 6));
    g.rotateX(rx).rotateY(ry).translate(x, y, z);
    this.add(g, colour, into);
  }

  build(tiles?: CanvasTexture): Group {
    const g = new Group();
    const mesh = (list: BufferGeometry[], m: MeshBasicMaterial): void => {
      if (!list.length) return;
      const mm = new Mesh(mergeGeometries(list)!, m);
      mm.userData.painted = true;
      g.add(mm);
    };
    mesh(this.parts, new MeshBasicMaterial({ vertexColors: true }));
    mesh(this.glow, new MeshBasicMaterial({ vertexColors: true }));
    if (tiles) mesh(this.tiles, new MeshBasicMaterial({ vertexColors: true, map: tiles }));
    return g;
  }
}

// Cloth, buckram and paper as they look on a real shelf: muted, a few strong.
const BINDINGS = [0x5b1f1c, 0x1f2a3d, 0x22392c, 0x8a6a32, 0xc9bea2, 0x4a3426, 0x55585a, 0x3f5263, 0x1a1a1a, 0x7a3b2e, 0x6b5a3e, 0x2e4a4a, 0x8c8577, 0x9b4a2a, 0x3b2f4a, 0xb8ad94];

/** The bookshop: wall-to-wall shelves, a thousand books, two low pendant lamps. */
export function bookRoom(W: number, deep: number): Group {
  const r = seeded(83);
  const warm = new Color(1.0, 0.68, 0.38).multiplyScalar(1.5);
  const lamps = [new Vector3(W * 0.3, 2.3, -deep * 0.55), new Vector3(W * 0.72, 2.3, -deep * 0.55)];
  const room = new Room(lamps.map((at) => ({ at, color: warm })), new Color(0.07, 0.055, 0.045));
  const floorY = 0.36;
  const top = 2.82;
  room.plane(W - 0.1, deep, W / 2, floorY, -deep / 2, -Math.PI / 2, 0, 0x3a2618);
  room.plane(W - 0.1, deep, W / 2, top, -deep / 2, Math.PI / 2, 0, 0x2b2119);
  room.plane(W - 0.1, top - floorY, W / 2, (top + floorY) / 2, -deep, 0, 0, 0x3a2a1f);
  for (const side of [0, 1]) room.plane(deep, top - floorY, side ? W - 0.05 : 0.05, (top + floorY) / 2, -deep / 2, 0, side ? -Math.PI / 2 : Math.PI / 2, 0x3a2a1f);
  // A rug down the middle.
  room.plane(W * 0.55, deep * 0.5, W * 0.55, floorY + 0.004, -deep * 0.55, -Math.PI / 2, 0, 0x4a1e1a);
  const wood = 0x4a3020;
  const shelves = [0.5, 0.88, 1.26, 1.64, 2.02, 2.4];
  /** A run of shelving whose front faces +z in its own frame, placed by a transform. */
  const run = (length: number, place: (g: BufferGeometry) => BufferGeometry): void => {
    const add = (g: BufferGeometry, c: number | Color): void => room.add(place(g), c);
    const depth = 0.3;
    const bays = Math.max(1, Math.round(length / 1.0));
    for (let i = 0; i <= bays; i++) add(new BoxGeometry(0.03, top - floorY - 0.1, depth).translate((i * length) / bays, (top + floorY - 0.1) / 2, 0), wood);
    add(new BoxGeometry(length, top - floorY - 0.1, 0.02).translate(length / 2, (top + floorY - 0.1) / 2, -depth / 2), 0x2e1f15);
    for (const y of shelves) {
      add(new BoxGeometry(length, 0.025, depth).translate(length / 2, y, 0), wood);
      if (y > 2.3) continue;
      let x = 0.03;
      while (x < length - 0.05) {
        if (r() < 0.05) { x += 0.04 + r() * 0.12; continue; }
        if (r() < 0.035) {
          // A few lying flat in a pile.
          let py = y + 0.0125;
          const n = 2 + Math.floor(r() * 4);
          for (let i = 0; i < n; i++) {
            const t = 0.025 + r() * 0.025;
            add(new BoxGeometry(0.16 + r() * 0.05, t, 0.2 + r() * 0.04).rotateY((r() - 0.5) * 0.2).translate(x + 0.1, py + t / 2, 0.02), new Color(BINDINGS[Math.floor(r() * BINDINGS.length)]).multiplyScalar(0.75 + r() * 0.4));
            py += t;
          }
          x += 0.22;
          continue;
        }
        const w = 0.02 + r() * 0.035 + (r() < 0.15 ? 0.03 : 0);
        const h = 0.17 + r() * 0.13;
        const d = 0.14 + r() * 0.09;
        const c = new Color(BINDINGS[Math.floor(r() * BINDINGS.length)]).multiplyScalar(0.7 + r() * 0.45);
        const lean = r() < 0.04 ? 0.18 : 0;
        add(new BoxGeometry(w, h, d).translate(0, h / 2, 0).rotateZ(lean).translate(x + w / 2 + (lean ? h * 0.09 : 0), y + 0.0125, depth / 2 - d / 2 - 0.01), c);
        // Titles and bands on some spines.
        if (r() < 0.4) add(new BoxGeometry(w * 0.8, 0.012 + r() * 0.02, 0.004).translate(x + w / 2, y + 0.0125 + h * (0.7 + r() * 0.15), depth / 2 - 0.009), r() < 0.5 ? 0xb39553 : 0xd8cfb8);
        x += w + 0.001 + (lean ? h * 0.18 : 0);
      }
    }
  };
  run(W - 0.5, (g) => g.translate(0.25, 0, -deep + 0.17));
  for (const side of [0, 1]) run(deep - 0.75, (g) => g.rotateY(side ? -Math.PI / 2 : Math.PI / 2).translate(side ? W - 0.21 : 0.21, 0, side ? -deep + 0.35 : -0.4));
  // Pendant lamps: a cord, a brass shade, the warm glow inside it.
  const glow = new Color(1, 0.72, 0.42).multiplyScalar(2.6);
  for (const l of lamps) {
    room.add(new BoxGeometry(0.008, top - l.y - 0.12, 0.008).translate(l.x, (top + l.y + 0.12) / 2, l.z), 0x111111);
    room.add(new CylinderGeometry(0.06, 0.2, 0.17, 20, 1, true).translate(l.x, l.y + 0.04, l.z), 0x6b5026);
    room.add(new CircleGeometry(0.19, 20).rotateX(Math.PI / 2).translate(l.x, l.y - 0.04, l.z), glow, 'glow');
  }
  return room.build();
}

/** The launderette: a row of front-loaders under dryers, a bench, cool strip lights. */
export function laundryRoom(W: number, deep: number): Group {
  // Two tubes over the machines, dim enough that the room falls off toward the floor and corners.
  const cool = new Color(0.82, 0.92, 1.0).multiplyScalar(0.62);
  const lamps = [new Vector3(W * 0.42, 2.7, -deep * 0.62), new Vector3(W * 0.72, 2.7, -deep * 0.62)];
  const room = new Room(lamps.map((at) => ({ at, color: cool })), new Color(0.035, 0.04, 0.045));
  const floorY = 0.36;
  const top = 2.82;
  room.plane(W - 0.1, deep, W / 2, floorY, -deep / 2, -Math.PI / 2, 0, 0x4a4f50);
  room.plane(W - 0.1, deep, W / 2, top, -deep / 2, Math.PI / 2, 0, 0x7c807e);
  room.plane(W - 0.1, top - floorY, W / 2, (top + floorY) / 2, -deep, 0, 0, 0xb9bfbf, 'tiles');
  for (const side of [0, 1]) room.plane(deep, top - floorY, side ? W - 0.05 : 0.05, (top + floorY) / 2, -deep / 2, 0, side ? -Math.PI / 2 : Math.PI / 2, 0x5f716d);
  const z = -deep + 0.36;
  // Mostly white enamel, one pair in stainless steel and an older beige pair.
  const finish = [0xc9cccb, 0xc9cccb, 0x8f969a, 0xc9cccb, 0xb9ad92, 0xc9cccb];
  const lights = [0x3cff6a, 0xffb02a];
  for (let i = 0; i < 6; i++) {
    const x = 1.95 + i * 0.66;
    for (const [y, h] of [[floorY + 0.43, 0.85], [floorY + 1.37, 0.78]] as const) {
      // Split finely, so the light from the tubes fades down each cabinet.
      room.add(new BoxGeometry(0.62, h, 0.6, 3, 8, 2).translate(x, y, z), finish[i]);
      const cy = y - 0.03;
      const front = z + 0.3;
      // Door: a grey bezel, a chrome ring, dark glass over the drum, a glint on the glass.
      room.add(new RingGeometry(0.2, 0.25, 28).translate(x, cy, front + 0.008), 0x6f777b);
      room.add(new TorusGeometry(0.2, 0.022, 8, 28).translate(x, cy, front + 0.018), 0xd8dfe3);
      room.add(new CircleGeometry(0.19, 28).translate(x, cy, front + 0.004), 0x0d1215);
      room.add(new RingGeometry(0.12, 0.17, 28).translate(x, cy, front + 0.006), 0x2a3236);
      room.add(new CircleGeometry(0.05, 12).scale(1, 0.45, 1).rotateZ(0.7).translate(x - 0.08, cy + 0.09, front + 0.03), new Color(0.32, 0.36, 0.4), 'glow');
      room.box(0.6, 0.08, 0.02, x, y + h / 2 - 0.08, front + 0.005, 0x2e3438);
      room.box(0.06, 0.03, 0.012, x + 0.2, y + h / 2 - 0.08, front + 0.018, 0x8a9094);
      room.add(new CircleGeometry(0.009, 8).translate(x - 0.22, y + h / 2 - 0.08, front + 0.018), new Color(lights[(i + (y > 1 ? 1 : 0)) % 2]).multiplyScalar(0.8), 'glow');
    }
  }
  room.box(3.9, 0.04, 0.62, 3.6, floorY + 1.84, z, 0x5d6365);
  // A slatted bench along the window, and a basket left on it.
  for (let k = 0; k < 4; k++) room.box(2.6, 0.03, 0.08, 3.6, floorY + 0.45, -0.6 + k * 0.1, 0x7a5c3e);
  for (const x of [2.5, 4.7]) room.box(0.05, 0.45, 0.32, x, floorY + 0.22, -0.45, 0x2b2f31);
  room.add(new BoxGeometry(0.42, 0.24, 0.3, 4, 2, 2).translate(4.1, floorY + 0.6, -0.45), 0x2f5670);
  // Strip lights.
  const tube = new Color(0.9, 0.97, 1.0).multiplyScalar(1.6);
  for (const l of lamps) room.add(new BoxGeometry(1.3, 0.04, 0.07).translate(l.x, top - 0.05, l.z), tube, 'glow');
  const tiles = painted(256, 256, (c) => {
    c.fillStyle = '#c3c9c8';
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = '#7d8786';
    for (let i = 0; i < 256; i += 32) { c.fillRect(0, i, 256, 2); c.fillRect(i, 0, 2, 256); }
  });
  tiles.wrapS = tiles.wrapT = RepeatWrapping;
  tiles.repeat.set(W / 1.2, (top - floorY) / 1.2);
  return room.build(tiles);
}

/** Paint a lit shop interior to stand behind the glass. */
export function interior(kind: 'books' | 'cafe' | 'laundry' | 'florist'): CanvasTexture {
  const r = seeded(kind.length * 13);
  return painted(1024, 512, (c) => {
    if (kind === 'books') {
      c.fillStyle = '#5a3a24';
      c.fillRect(0, 0, 1024, 512);
      for (let row = 0; row < 5; row++) {
        let x = 10;
        const y = 40 + row * 92;
        c.fillStyle = '#3a2416';
        c.fillRect(0, y + 78, 1024, 12);
        while (x < 1010) {
          const w = 8 + r() * 14;
          const h = 52 + r() * 24;
          const hue = [20, 35, 200, 120, 0, 280, 45][Math.floor(r() * 7)];
          c.fillStyle = `hsl(${hue}, ${22 + r() * 25}%, ${14 + r() * 20}%)`;
          c.fillRect(x, y + 78 - h, w, h);
          x += w + 1;
        }
      }
      const lamp = c.createRadialGradient(512, 60, 10, 512, 160, 520);
      lamp.addColorStop(0, 'rgba(255,214,150,0.32)');
      lamp.addColorStop(1, 'rgba(255,200,140,0)');
      c.fillStyle = lamp;
      c.fillRect(0, 0, 1024, 512);
      const dark = c.createRadialGradient(512, 200, 200, 512, 260, 700);
      dark.addColorStop(0, 'rgba(0,0,0,0)');
      dark.addColorStop(1, 'rgba(12,6,2,0.75)');
      c.fillStyle = dark;
      c.fillRect(0, 0, 1024, 512);
    } else if (kind === 'cafe') {
      const wall = c.createLinearGradient(0, 0, 0, 512);
      wall.addColorStop(0, '#7a4a26');
      wall.addColorStop(0.55, '#5a321a');
      wall.addColorStop(1, '#2a170d');
      c.fillStyle = wall;
      c.fillRect(0, 0, 1024, 512);
      // Shelves of jars and cups behind the counter.
      for (const y of [150, 230]) {
        c.fillStyle = '#2b190e';
        c.fillRect(560, y, 440, 8);
        for (let x = 570; x < 990; x += 22 + r() * 14) {
          c.fillStyle = `hsl(${25 + r() * 25}, ${30 + r() * 30}%, ${30 + r() * 35}%)`;
          const h = 18 + r() * 22;
          c.fillRect(x, y - h, 12 + r() * 8, h);
        }
      }
      // Counter, tables and chairs in silhouette.
      c.fillStyle = '#24140b';
      c.fillRect(540, 300, 484, 212);
      c.fillStyle = '#6b4127';
      c.fillRect(540, 296, 484, 10);
      for (let i = 0; i < 3; i++) {
        const x = 90 + i * 160;
        c.fillStyle = '#1e1009';
        c.fillRect(x - 55, 340, 110, 10);
        c.fillRect(x - 5, 340, 10, 110);
        c.fillRect(x - 80, 360, 26, 90);
        c.fillRect(x + 54, 360, 26, 90);
      }
      // Pendant lamps: cords and soft pools of light.
      for (let i = 0; i < 4; i++) {
        const x = 110 + i * 260;
        c.fillStyle = '#1a0e07';
        c.fillRect(x - 1, 0, 2, 92);
        const g = c.createRadialGradient(x, 104, 4, x, 120, 170);
        g.addColorStop(0, 'rgba(255,226,170,0.95)');
        g.addColorStop(0.12, 'rgba(255,190,110,0.55)');
        g.addColorStop(1, 'rgba(255,150,60,0)');
        c.fillStyle = g;
        c.fillRect(x - 180, 0, 360, 330);
        c.fillStyle = '#3a2412';
        c.beginPath();
        c.moveTo(x - 26, 108);
        c.lineTo(x - 10, 88);
        c.lineTo(x + 10, 88);
        c.lineTo(x + 26, 108);
        c.fill();
      }
    } else if (kind === 'laundry') {
      c.fillStyle = '#8b9a9d';
      c.fillRect(0, 0, 1024, 512);
      // Tiled wall, a dark counter line, then the row of machines.
      c.fillStyle = 'rgba(40,52,56,0.35)';
      for (let y = 0; y < 230; y += 26) c.fillRect(0, y, 1024, 2);
      for (let x = 0; x < 1024; x += 26) c.fillRect(x, 0, 2, 230);
      c.fillStyle = '#4d585b';
      c.fillRect(0, 214, 1024, 16);
      for (let i = 0; i < 6; i++) {
        const x = 40 + i * 165;
        c.fillStyle = '#c3cacb';
        c.fillRect(x, 230, 140, 230);
        c.fillStyle = '#8fa1a8';
        c.beginPath();
        c.arc(x + 70, 350, 46, 0, 7);
        c.fill();
        c.fillStyle = '#29343a';
        c.beginPath();
        c.arc(x + 70, 350, 36, 0, 7);
        c.fill();
      }
      c.fillStyle = '#6f8a96';
      c.fillRect(0, 460, 1024, 52);
    } else {
      c.fillStyle = '#20231f';
      c.fillRect(0, 0, 1024, 512);
    }
  });
}

/** Ridged steel shutter pulled down over a closed shop. */
export function shutter(w: number, h: number): Mesh {
  const t = painted(64, 256, (c) => {
    for (let y = 0; y < 256; y += 16) {
      const grd = c.createLinearGradient(0, y, 0, y + 16);
      grd.addColorStop(0, '#9aa0a4');
      grd.addColorStop(0.5, '#6d7377');
      grd.addColorStop(1, '#4a5054');
      c.fillStyle = grd;
      c.fillRect(0, y, 64, 16);
    }
  });
  t.repeat.set(w, h / 1.2);
  t.wrapS = t.wrapT = 1000;
  const m = new Mesh(new PlaneGeometry(w, h), new MeshStandardMaterial({ map: t, roughness: 0.45, metalness: 0.6, envMapIntensity: 0.8 }));
  m.receiveShadow = true;
  return m;
}

export interface Signals {
  group: Group;
  /** 0 = walk, 1 = flashing walk, 2 = wait. */
  setPed: (state: 0 | 1 | 2, blink: boolean) => void;
  /** 0 = green, 1 = amber, 2 = red. */
  setCar: (state: 0 | 1 | 2) => void;
}

/** Pedestrian and traffic lights at the crossing, with push-button boxes. */
export function signals(world: CollisionWorld): Signals {
  const g = new Group();
  const pole = plain(0x2a2e31, 0.45, 0.6);
  const housing = plain(0x141618, 0.5, 0.3);
  const yellow = plain(0xd8b02a, 0.4);
  const lamp = (color: number): MeshStandardMaterial => new MeshStandardMaterial({ color: 0x050505, emissive: color, emissiveIntensity: 0, roughness: 0.25 });
  const icon = (walk: boolean, color: string): CanvasTexture => painted(128, 128, (c) => {
    c.fillStyle = '#000';
    c.fillRect(0, 0, 128, 128);
    c.fillStyle = color;
    c.save();
    c.translate(64, 64);
    c.beginPath();
    c.arc(0, -38, 10, 0, 7);
    c.fill();
    c.lineCap = 'round';
    c.strokeStyle = color;
    c.lineWidth = 14;
    c.beginPath();
    c.moveTo(0, -22);
    c.lineTo(walk ? 4 : 0, 12);
    c.stroke();
    c.lineWidth = 11;
    c.beginPath();
    if (walk) { c.moveTo(4, 12); c.lineTo(-14, 44); c.moveTo(4, 12); c.lineTo(20, 42); c.moveTo(0, -14); c.lineTo(-18, 6); c.moveTo(0, -14); c.lineTo(18, 2); } else { c.moveTo(-6, 12); c.lineTo(-8, 46); c.moveTo(6, 12); c.lineTo(8, 46); c.moveTo(-10, -18); c.lineTo(-14, 14); c.moveTo(10, -18); c.lineTo(14, 14); }
    c.stroke();
    c.restore();
  });
  const pedRed = lamp(0xff2a1a);
  pedRed.emissiveMap = icon(false, '#fff');
  const pedGreen = lamp(0x40ff9a);
  pedGreen.emissiveMap = icon(true, '#fff');
  const carRed = lamp(0xff2a14);
  const carAmber = lamp(0xffa21a);
  const carGreen = lamp(0x2cffa0);
  const lens = (m: MeshStandardMaterial, y: number, z: number, r: number): Mesh => {
    const disc = new Mesh(new CylinderGeometry(r, r, 0.01, 24), m);
    disc.rotation.x = Math.PI / 2;
    disc.position.set(0, y, z);
    return disc;
  };
  const pedHead = (): Group => {
    const h = new Group();
    h.add(at(slab(0.26, 0.5, 0.16, housing, 0.02), 0, 0, 0));
    for (const [m, y] of [[pedRed, 0.12], [pedGreen, -0.12]] as const) {
      const face = new Mesh(new PlaneGeometry(0.19, 0.19), m);
      face.position.set(0, y, 0.081);
      h.add(face);
      h.add(at(slab(0.24, 0.02, 0.07, housing, 0.005), 0, y + 0.11, 0.11));
    }
    return h;
  };
  const carHead = (): Group => {
    const h = new Group();
    h.add(at(slab(0.3, 0.86, 0.2, housing, 0.03), 0, 0, 0));
    for (const [m, y] of [[carRed, 0.27], [carAmber, 0], [carGreen, -0.27]] as const) {
      h.add(lens(m, y, 0.102, 0.09));
      h.add(at(slab(0.24, 0.02, 0.12, housing, 0.005), 0, y + 0.11, 0.15));
    }
    return h;
  };
  const post = (x: number, z: number, pedFacing: number, car: number | null, button: number): void => {
    const p = new Mesh(new CylinderGeometry(0.05, 0.055, 3.1, 14), pole);
    p.position.set(x, L.kerbH + 1.55, z);
    p.castShadow = true;
    g.add(p);
    g.add(at(pedHead(), x, L.kerbH + 2.35, z, pedFacing));
    if (car !== null) g.add(at(carHead(), x, L.kerbH + 2.95 + 0.1, z, car));
    const box = at(slab(0.12, 0.2, 0.1, yellow, 0.02), x, L.kerbH + 1.05, z, button);
    box.translateZ(0.08);
    g.add(box);
    world.post(`signal${x}${z}`, x, z, 0.1);
  };
  const { x0, x1 } = L.crossing;
  post(x0 - 0.35, L.near.z0 + 0.4, Math.PI, -Math.PI / 2, Math.PI / 2);
  post(x1 + 0.35, L.near.z0 + 0.4, Math.PI, null, -Math.PI / 2);
  post(x1 + 0.35, L.far.z1 - 0.4, 0, Math.PI / 2, -Math.PI / 2);
  post(x0 - 0.35, L.far.z1 - 0.4, 0, null, Math.PI / 2);
  return {
    group: g,
    setPed: (state, blink) => {
      pedGreen.emissiveIntensity = state === 0 || (state === 1 && blink) ? 5 : 0;
      pedRed.emissiveIntensity = state === 2 ? 4.5 : 0;
    },
    setCar: (state) => {
      carGreen.emissiveIntensity = state === 0 ? 6 : 0;
      carAmber.emissiveIntensity = state === 1 ? 6 : 0;
      carRed.emissiveIntensity = state === 2 ? 6 : 0;
    },
  };
}

/** Road paint: zebra stripes, stop lines, centre dashes, zig-zags and a bus box. */
export function markings(wet: WetGround): { group: Group; materials: Material[] } {
  const g = new Group();
  const white = wet.wet(plain(0xd8d8d2, 0.55, 0, { envMapIntensity: 0.3 }), { puddles: 0.2, scale: 2.6, sheen: 0.4, darken: 0.2 });
  const yellow = wet.wet(plain(0xd9a92a, 0.55, 0, { envMapIntensity: 0.3 }), { puddles: 0.2, scale: 2.6, sheen: 0.4, darken: 0.2 });
  const paint = (m: MeshStandardMaterial, x: number, z: number, w: number, d: number, yaw = 0): void => {
    const s = new Mesh(new PlaneGeometry(w, d), m);
    s.rotation.set(-Math.PI / 2, 0, yaw);
    s.position.set(x, 0.004, z);
    s.receiveShadow = true;
    g.add(s);
  };
  const { x0, x1 } = L.crossing;
  for (let z = L.road.z0 + 0.35; z < L.road.z1 - 0.2; z += 1.0) paint(white, (x0 + x1) / 2, z + 0.25, x1 - x0, 0.5);
  paint(white, x0 - 1.4, (L.laneE + L.road.z1) / 2 - 0.55, 0.3, 2.3);
  paint(white, x1 + 1.4, (L.laneW + L.road.z0) / 2 + 0.55, 0.3, 2.3);
  const mid = (L.road.z0 + L.road.z1) / 2;
  for (let x = L.road.x0 + 3; x < L.road.x1 - 4; x += 3) {
    if (x > x0 - 8 && x < x1 + 8) continue;
    paint(white, x, mid, 1.5, 0.12);
  }
  // Bus box at the far stop.
  const fs = L.farShelter;
  // Long enough for the bus, which stops with its door at the shelter's west end.
  const bx0 = fs.x0 - 1.8;
  const bx1 = fs.x0 + 10.0;
  for (const [x, z, w, d] of [[(bx0 + bx1) / 2, L.road.z0 + 1.9, bx1 - bx0, 0.1], [bx0, L.road.z0 + 0.95, 0.1, 1.9], [bx1, L.road.z0 + 0.95, 0.1, 1.9]] as const) paint(yellow, x, z, w, d);
  const word = new MeshStandardMaterial({
    map: painted(512, 128, (c) => {
      c.fillStyle = '#d9a92a';
      c.font = `700 104px ${SIGN}`;
      c.textAlign = 'center';
      c.fillText('BUS STOP', 256, 104);
    }), transparent: true, roughness: 0.55, depthWrite: false,
  });
  wet.wet(word, { puddles: 0.2, scale: 2.6, sheen: 0.4, darken: 0.2 });
  const text = new Mesh(new PlaneGeometry(3.2, 0.8), word);
  text.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
  text.position.set(bx0 + 1.6, 0.005, L.road.z0 + 0.9);
  g.add(text);
  return { group: g, materials: [white, yellow, word] };
}
