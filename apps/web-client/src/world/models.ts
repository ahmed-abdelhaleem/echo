import {
  Box3, BoxGeometry, CanvasTexture, CapsuleGeometry, CatmullRomCurve3, Color, CylinderGeometry, DoubleSide, ExtrudeGeometry, Group, LatheGeometry, Mesh, MeshPhysicalMaterial,
  MeshStandardMaterial, PlaneGeometry, Raycaster, Shape, SphereGeometry, SRGBColorSpace, TubeGeometry, Vector2, Vector3, type Texture,
} from 'three';
import { grip, type ItemSpec } from '../play/item';
import { plain, slab, type Kit } from './kit';

/** Paint onto a canvas and use it as a texture. */
export function painted(width: number, height: number, draw: (c: CanvasRenderingContext2D) => void): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const shadowed = <T extends Mesh>(m: T): T => { m.castShadow = true; m.receiveShadow = true; return m; };

/** Small deterministic random source, so scenes are identical every run. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Stoneware mug with a chip mended in gold. */
export function mug(): ItemSpec {
  const g = new Group();
  const glaze = new MeshPhysicalMaterial({ color: 0x5f7f86, roughness: 0.32, clearcoat: 0.5, clearcoatRoughness: 0.25, envMapIntensity: 0.9 });
  const profile = [[0, 0], [0.031, 0], [0.0345, 0.003], [0.0395, 0.02], [0.041, 0.05], [0.0412, 0.088], [0.0405, 0.0925], [0.0385, 0.0925], [0.0375, 0.088], [0.0368, 0.05], [0.0345, 0.012], [0, 0.009]];
  const cup = shadowed(new Mesh(new LatheGeometry(profile.map(([x, y]) => new Vector2(x, y)), 48), glaze));
  const handle = shadowed(new Mesh(new TubeGeometry(new CatmullRomCurve3([
    new Vector3(-0.038, 0.074, 0), new Vector3(-0.058, 0.076, 0), new Vector3(-0.069, 0.058, 0), new Vector3(-0.064, 0.034, 0), new Vector3(-0.038, 0.024, 0),
  ]), 24, 0.0052, 10), glaze));
  // The repair: a fine gold seam running down from the rim.
  const gold = plain(0xd8a94a, 0.28, 1);
  const seam = new CatmullRomCurve3([[1.12, 0.0935], [1.2, 0.078], [1.13, 0.064], [1.3, 0.05]].map(([t, y]) => new Vector3(Math.cos(t) * 0.0416, y, Math.sin(t) * 0.0416)));
  const branch = new CatmullRomCurve3([[1.2, 0.078], [1.42, 0.086], [1.5, 0.0935]].map(([t, y]) => new Vector3(Math.cos(t) * 0.0416, y, Math.sin(t) * 0.0416)));
  // It crosses the rim and shows on the inside wall, where the holder sees it.
  const inner = new CatmullRomCurve3([[-1.95, 0.0416, 0.07], [-1.88, 0.0418, 0.086], [-1.9, 0.0395, 0.0935], [-1.93, 0.0372, 0.088], [-2.05, 0.0366, 0.076], [-1.96, 0.036, 0.064], [-2.1, 0.0355, 0.058]].map(([t, r, y]) => new Vector3(Math.cos(t) * r, y, Math.sin(t) * r)));
  const chip = shadowed(new Mesh(new SphereGeometry(0.0034, 14, 10), gold));
  chip.scale.set(1.5, 0.55, 0.9);
  chip.position.set(Math.cos(-1.9) * 0.0395, 0.0922, Math.sin(-1.9) * 0.0395);
  g.add(chip, new Mesh(new TubeGeometry(inner, 40, 0.0011, 6), gold));
  g.add(cup, handle, shadowed(new Mesh(new TubeGeometry(seam, 20, 0.0009, 6), gold)), new Mesh(new TubeGeometry(branch, 12, 0.0008, 6), gold));
  const tea = new Mesh(new CylinderGeometry(0.0366, 0.0366, 0.001, 32), plain(0x3a2213, 0.12));
  tea.position.y = 0.055;
  g.add(tea);
  return {
    id: 'mug', object: g, zoom: 32, over: 'L', shape: { kind: 'cylinder', radius: 0.0415, y0: 0, y1: 0.0925 },
    main: grip([0.046, 0.045, 0.012], [-0.25, 0.05, -1], [-1, 0, 0.1], 'mug', [0.75, 0.25, 0.6]),
    inspect: { right: 0.05, up: 0.02, forward: 0.33, pitch: 0.28, yaw: -0.35 },
    carry: { right: 0.13, up: -0.1, forward: 0.3, pitch: 0 },
  };
}

export interface Phone extends ItemSpec { screen: MeshStandardMaterial; show: (lines: PhoneScreen) => void }
export interface PhoneScreen { from: string; message: string; time: string; reply?: string; typing?: boolean }

export function phone(): Phone {
  const g = new Group();
  const shape = new Shape();
  const [w, h, r] = [0.0725, 0.149, 0.011];
  shape.moveTo(-w / 2 + r, -h / 2).lineTo(w / 2 - r, -h / 2).quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r)
    .lineTo(w / 2, h / 2 - r).quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2)
    .lineTo(-w / 2 + r, h / 2).quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r).lineTo(-w / 2, -h / 2 + r).quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  const body = shadowed(new Mesh(new ExtrudeGeometry(shape, { depth: 0.0058, bevelEnabled: true, bevelSize: 0.0009, bevelThickness: 0.0009, bevelSegments: 3, curveSegments: 8 }), plain(0x23262b, 0.32, 0.75)));
  body.position.z = -0.0068;
  const texture = painted(512, 1056, () => {});
  const screen = new MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: 1.1, roughness: 0.12, envMapIntensity: 0.4 });
  const face = new Mesh(new PlaneGeometry(0.068, 0.1402), screen);
  face.position.z = 0.0004;
  const bump = shadowed(new Mesh(new BoxGeometry(0.026, 0.026, 0.0022), plain(0x16181c, 0.2, 0.5)));
  bump.position.set(-0.018, 0.053, -0.0086);
  g.add(body, face, bump);
  const canvas = texture.image as HTMLCanvasElement;
  const show = (s: PhoneScreen): void => {
    const c = canvas.getContext('2d')!;
    const bg = c.createLinearGradient(0, 0, 0, 1056);
    bg.addColorStop(0, '#141b26');
    bg.addColorStop(1, '#0c1017');
    c.fillStyle = bg;
    c.fillRect(0, 0, 512, 1056);
    c.fillStyle = '#e8edf4';
    c.font = '600 30px -apple-system, system-ui, sans-serif';
    c.fillText(s.time, 34, 52);
    c.fillStyle = '#23303f';
    c.beginPath();
    c.arc(256, 142, 44, 0, 7);
    c.fill();
    c.fillStyle = '#cfd9e6';
    c.font = '500 40px -apple-system, system-ui, sans-serif';
    c.textAlign = 'center';
    c.fillText(s.from.charAt(0), 256, 156);
    c.font = '500 28px -apple-system, system-ui, sans-serif';
    c.fillText(s.from, 256, 222);
    c.textAlign = 'left';
    const bubble = (text: string, y: number, mine: boolean): number => {
      c.font = '400 34px -apple-system, system-ui, sans-serif';
      const lines: string[] = [];
      let line = '';
      for (const word of text.split(' ')) {
        if (c.measureText(`${line} ${word}`).width > 330 && line) { lines.push(line); line = word; } else line = line ? `${line} ${word}` : word;
      }
      lines.push(line);
      const width = Math.max(...lines.map((l) => c.measureText(l).width)) + 56;
      const height = lines.length * 44 + 36;
      const x = mine ? 512 - 28 - width : 28;
      c.fillStyle = mine ? '#c98a4b' : '#26313f';
      c.beginPath();
      c.roundRect(x, y, width, height, 30);
      c.fill();
      c.fillStyle = mine ? '#1a1108' : '#eef3f9';
      lines.forEach((l, i) => c.fillText(l, x + 28, y + 52 + i * 44));
      return y + height + 22;
    };
    const y = bubble(s.message, 290, false);
    if (s.typing) bubble('…', y + 10, true);
    if (s.reply) bubble(s.reply, y + 10, true);
    c.strokeStyle = '#2c3a4a';
    c.lineWidth = 3;
    c.beginPath();
    c.roundRect(28, 950, 456, 70, 35);
    c.stroke();
    texture.needsUpdate = true;
  };
  return {
    id: 'phone', object: g, screen, show, zoom: 25, shape: { kind: 'box', min: [-0.0372, -0.0755, -0.0078], max: [0.0372, 0.0755, 0.0004] },
    main: grip([0.03, -0.03, -0.031], [-0.55, 0.8, 0.12], [0.05, 0.0, 1], 'plate', [0.7, -0.35, 0.6]),
    inspect: { right: 0.03, up: 0.07, forward: 0.31, pitch: -0.62 },
    carry: { right: 0.16, up: -0.12, forward: 0.26, pitch: -0.9 },
  };
}

/** Framed photograph, facing +Z. */
export async function photograph(kit: Kit, picture: Texture): Promise<ItemSpec> {
  const g = new Group();
  const frame = await kit.model('standing_picture_frame_01');
  frame.rotation.y = -Math.PI / 2;
  g.add(frame);
  // The bought frame is empty; slide the print in just in front of its glass.
  frame.updateMatrixWorld(true);
  const box = new Box3().setFromObject(frame);
  const print = new Mesh(new PlaneGeometry(0.168, 0.218), new MeshStandardMaterial({ map: picture, emissive: 0xffffff, emissiveMap: picture, emissiveIntensity: 0.12, roughness: 0.4, envMapIntensity: 0.25 }));
  const hit = new Raycaster(new Vector3(0, 0.125, box.max.z + 0.1), new Vector3(0, 0, -1)).intersectObject(frame, true)[0];
  const above = new Raycaster(new Vector3(0, 0.2, box.max.z + 0.1), new Vector3(0, 0, -1)).intersectObject(frame, true)[0];
  if (hit && above) {
    print.position.copy(hit.point).lerp(above.point, 0);
    print.rotation.x = -Math.atan2(hit.point.z - above.point.z, above.point.y - hit.point.y);
    print.position.z += 0.0015;
  }
  g.add(print);
  return {
    id: 'photograph', object: g, hand: 'R', zoom: 34,
    main: grip([0.112, 0.095, -0.006], [-0.35, 0.35, -1], [-1, 0, 0.12], 'plate', [0.8, 0.1, 0.55]),
    second: grip([-0.112, 0.095, -0.006], [0.35, 0.35, -1], [1, 0, 0.12], 'plate', [-0.8, 0.1, 0.55]),
    inspect: { right: 0, up: -0.02, forward: 0.36, pitch: -0.34 },
    carry: { right: 0.16, up: -0.2, forward: 0.28, pitch: -0.5 },
  };
}

export interface Sketchbook extends ItemSpec { open: (amount: number) => void }

/** Clothbound sketchbook. Local +Z is the cover, +Y the top edge; it hinges on -X. */
export function sketchbook(page: CanvasTexture): Sketchbook {
  const g = new Group();
  const cloth = plain(0x2f4b46, 0.82);
  const paper = plain(0xf0e8d8, 0.9);
  const [w, h] = [0.15, 0.21];
  const back = shadowed(new Mesh(new BoxGeometry(w, h, 0.0025), cloth));
  back.position.z = 0.00125;
  const block = shadowed(new Mesh(new BoxGeometry(w - 0.006, h - 0.008, 0.013), paper));
  block.position.z = 0.009;
  const drawing = new Mesh(new PlaneGeometry(w - 0.008, h - 0.01), new MeshStandardMaterial({ map: page, roughness: 0.92, envMapIntensity: 0.4 }));
  drawing.position.z = 0.0157;
  const hinge = new Group();
  hinge.position.set(-w / 2, 0, 0.0168);
  const cover = shadowed(new Mesh(new BoxGeometry(w, h, 0.0025), cloth));
  cover.position.x = w / 2;
  const inside = new Mesh(new PlaneGeometry(w - 0.008, h - 0.01), new MeshStandardMaterial({
    color: 0xe9dfcb, roughness: 0.92,
    map: painted(300, 420, (c) => {
      c.fillStyle = '#efe6d4';
      c.fillRect(0, 0, 300, 420);
      c.fillStyle = '#4a4038';
      c.font = 'italic 25px Georgia, serif';
      c.fillText('This book belongs to', 34, 176);
      c.font = 'italic 36px "Snell Roundhand", "Segoe Script", cursive';
      c.fillText('Idris', 98, 230);
    }),
    side: DoubleSide,
  }));
  inside.rotation.y = Math.PI;
  inside.position.set(w / 2, 0, -0.0014);
  const spine = shadowed(new Mesh(new CylinderGeometry(0.0088, 0.0088, h, 12, 1, false, Math.PI, Math.PI), cloth));
  spine.position.set(-w / 2 + 0.001, 0, 0.0084);
  const strap = shadowed(new Mesh(new BoxGeometry(0.007, h + 0.002, 0.0008), plain(0x9b3d2e, 0.6)));
  strap.position.set(w * 0.86, 0, 0.0018);
  hinge.add(cover, inside, strap);
  g.add(back, block, drawing, hinge, spine);
  return {
    id: 'sketchbook', object: g, zoom: 32, shape: { kind: 'box', min: [-0.084, -0.105, 0], max: [0.075, 0.105, 0.0155] },
    open: (amount) => { hinge.rotation.y = -amount * 2.75; },
    main: grip([0.082, -0.03, -0.012], [-0.75, 0.6, -0.12], [-0.25, 0, 1], 'plate', [0.8, -0.3, 0.6]),
    second: grip([-0.085, -0.03, -0.012], [0.7, 0.65, -0.12], [0.25, 0, 1], 'plate', [-0.8, -0.3, 0.6]),
    inspect: { right: 0.03, up: 0.0, forward: 0.36, pitch: -0.72 },
    carry: { right: 0.18, up: -0.2, forward: 0.22, pitch: -0.5, yaw: 0.4 },
  };
}

/** Closed vintage suitcase standing upright, handle on top. */
export async function suitcase(kit: Kit): Promise<ItemSpec> {
  const g = new Group();
  const body = await kit.model('vintage_suitcase', /suitcase_01/);
  body.position.set(-0.455 * 0.92, 0, 0.01);
  body.scale.setScalar(0.92);
  g.add(body);
  return {
    id: 'suitcase', object: g, burden: 0.78, liftHeight: 0.02,
    main: grip([0, 0.497, -0.045], [-1, -0.45, 0], [0, -1, 0], 'wrap', [0, 1, 0]),
    inspect: { right: 0.31, up: -0.98, forward: 0.06, pitch: 0, yaw: Math.PI / 2 },
    carry: { right: 0.31, up: -0.98, forward: 0.06, pitch: 0, yaw: Math.PI / 2 },
  };
}

/** Glass tip jar with two coins and a folded paper star. */
export function tipJar(): Group {
  const g = new Group();
  const glass = new MeshPhysicalMaterial({ color: 0xdfeee8, roughness: 0.06, transmission: 0, transparent: true, opacity: 0.24, side: DoubleSide, envMapIntensity: 1.6, clearcoat: 1 });
  const p = [[0, 0.002], [0.052, 0.002], [0.056, 0.008], [0.057, 0.11], [0.05, 0.128], [0.046, 0.133], [0.047, 0.15], [0.049, 0.152]];
  g.add(new Mesh(new LatheGeometry(p.map(([x, y]) => new Vector2(x, y)), 40), glass));
  const base = shadowed(new Mesh(new CylinderGeometry(0.052, 0.052, 0.006, 40), plain(0xbfd2cb, 0.1, 0, { transparent: true, opacity: 0.5 })));
  base.position.y = 0.004;
  g.add(base);
  const copper = plain(0xb9783f, 0.35, 1);
  for (const [x, y, z, t] of [[0.015, 0.009, 0.01, 0.06], [-0.012, 0.011, -0.01, -0.12]]) {
    const coin = shadowed(new Mesh(new CylinderGeometry(0.0115, 0.0115, 0.002, 24), copper));
    coin.position.set(x, y, z);
    coin.rotation.x = t;
    g.add(coin);
  }
  const s = new Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.0085 : 0.018;
    const t = (i / 10) * Math.PI * 2 + 0.3;
    if (i === 0) s.moveTo(Math.cos(t) * r, Math.sin(t) * r); else s.lineTo(Math.cos(t) * r, Math.sin(t) * r);
  }
  const star = shadowed(new Mesh(new ExtrudeGeometry(s, { depth: 0.004, bevelEnabled: true, bevelSize: 0.0025, bevelThickness: 0.003, bevelSegments: 2 }), plain(0xe2b9a0, 0.85)));
  star.position.set(-0.008, 0.028, 0.012);
  star.rotation.set(-1.0, 0.3, 0.2);
  g.add(star);
  const label = new Mesh(new CylinderGeometry(0.0575, 0.0575, 0.04, 32, 1, true, -0.55, 1.1), new MeshStandardMaterial({
    roughness: 0.9, map: painted(256, 128, (c) => {
      c.fillStyle = '#e9dcc3';
      c.fillRect(0, 0, 256, 128);
      c.fillStyle = '#4b372a';
      c.font = 'italic 52px Georgia, serif';
      c.textAlign = 'center';
      c.fillText('thank you', 128, 80);
    }),
  }));
  label.position.y = 0.068;
  g.add(label);
  return g;
}

/** A plump pillow: a rounded box pinched toward its edges. */
export function pillow(w: number, h: number, d: number, material: MeshStandardMaterial): Mesh {
  const seg = 22;
  const mesh = slab(w, h, d, material, 0.02);
  const g = new BoxGeometry(w, h, d, seg, 4, seg);
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / (w / 2);
    const z = p.getZ(i) / (d / 2);
    const edge = (1 - Math.pow(Math.abs(x), 3.2)) * (1 - Math.pow(Math.abs(z), 3.2));
    const wrinkle = Math.sin(x * 9 + z * 4) * Math.sin(z * 7 - x * 3) * 0.05;
    p.setY(i, p.getY(i) * (0.14 + 0.86 * Math.pow(Math.max(edge, 0), 0.42) + wrinkle * edge));
    p.setX(i, p.getX(i) * (1 - 0.05 * z * z));
    p.setZ(i, p.getZ(i) * (1 - 0.06 * x * x));
    uv.setXY(i, p.getX(i), p.getZ(i));
  }
  g.computeVertexNormals();
  mesh.geometry = g;
  return mesh;
}

/** Potted cable or cord between points. */
export function cord(points: [number, number, number][], radius: number, color: number): Mesh {
  return shadowed(new Mesh(new TubeGeometry(new CatmullRomCurve3(points.map((p) => new Vector3(...p))), points.length * 10, radius, 6), plain(color, 0.7)));
}

export function rod(radius: number, length: number, material: MeshStandardMaterial): Mesh {
  return shadowed(new Mesh(new CapsuleGeometry(radius, Math.max(length - radius * 2, 0.001), 6, 14), material));
}

export const tone = (hex: number, k: number): Color => new Color(hex).multiplyScalar(k);
