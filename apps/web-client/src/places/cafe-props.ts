import {
  AdditiveBlending, BufferGeometry, CanvasTexture, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, LatheGeometry, LineBasicMaterial, LineSegments, Mesh,
  MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, SphereGeometry, TorusGeometry, Vector2, type Material,
} from 'three';
import { at, plain, slab } from '../world/kit';
import { cord, painted, rod, seeded } from '../world/models';

const shadowed = <T extends Mesh>(m: T): T => { m.castShadow = true; m.receiveShadow = true; return m; };

const lathe = (profile: number[][], material: Material, segments = 32): Mesh =>
  shadowed(new Mesh(new LatheGeometry(profile.map(([x, y]) => new Vector2(x, y)), segments), material));

const cylinder = (r: number, h: number, material: Material, segments = 24): Mesh => shadowed(new Mesh(new CylinderGeometry(r, r, h, segments), material));

/** Clear glass that still reads as glass at night: mostly reflection, a little tint. */
export function glassMaterial(tint = 0xdfeae6, opacity = 0.16): MeshPhysicalMaterial {
  return new MeshPhysicalMaterial({ color: tint, roughness: 0.04, metalness: 0, transparent: true, opacity, depthWrite: false, envMapIntensity: 1.8, clearcoat: 1, side: DoubleSide });
}

/** Two-group espresso machine in brushed steel and oxblood enamel. Front faces +Z, base at y = 0. */
export function espressoMachine(): Group {
  const g = new Group();
  const steel = plain(0xc3c7cc, 0.24, 1);
  const dark = plain(0x1b1c1e, 0.45, 0.3);
  const enamel = new MeshPhysicalMaterial({ color: 0x6e1c17, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.2, envMapIntensity: 0.9 });
  const black = plain(0x101010, 0.5);
  // Feet, body, enamel side panels and a raised cup warmer.
  for (const x of [-0.27, 0.27]) for (const z of [-0.18, 0.18]) g.add(at(cylinder(0.018, 0.04, dark, 12), x, 0.02, z));
  g.add(at(slab(0.66, 0.1, 0.48, steel, 0.012), 0, 0.09, 0));
  g.add(at(slab(0.66, 0.28, 0.42, steel, 0.02), 0, 0.28, -0.03));
  g.add(at(slab(0.6, 0.16, 0.012, enamel, 0.004), 0, 0.32, 0.186));
  for (const x of [-0.336, 0.336]) g.add(at(slab(0.014, 0.26, 0.38, enamel, 0.004), x, 0.28, -0.03));
  g.add(at(slab(0.62, 0.03, 0.4, steel, 0.01), 0, 0.435, -0.03));
  for (const z of [-0.2, 0.14]) { const r = rod(0.006, 0.6, steel); r.rotation.z = Math.PI / 2; g.add(at(r, 0, 0.47, z)); }
  for (const x of [-0.3, 0.3]) for (const z of [-0.2, 0.14]) g.add(at(rod(0.006, 0.04, steel), x, 0.455, z));
  // Group heads with their portafilters locked in.
  for (const x of [-0.15, 0.15]) {
    g.add(at(cylinder(0.05, 0.05, steel, 28), x, 0.215, 0.215));
    g.add(at(cylinder(0.044, 0.028, steel, 28), x, 0.18, 0.23));
    const handle = rod(0.013, 0.13, black);
    handle.rotation.set(Math.PI / 2 - 0.12, 0, 0);
    g.add(at(handle, x, 0.17, 0.32));
    for (const s of [-1, 1]) g.add(at(cylinder(0.004, 0.02, steel, 8), x + s * 0.012, 0.158, 0.23));
  }
  // Drip tray with its grate.
  g.add(at(slab(0.6, 0.035, 0.17, steel, 0.006), 0, 0.058, 0.25));
  for (let i = 0; i < 12; i++) g.add(at(slab(0.006, 0.004, 0.15, dark, 0.001), -0.275 + i * 0.05, 0.078, 0.25));
  // Pressure gauge, buttons and the steam wand.
  const dial = new MeshStandardMaterial({
    roughness: 0.3, map: painted(128, 128, (c) => {
      c.fillStyle = '#f1ebdd';
      c.beginPath(); c.arc(64, 64, 62, 0, 7); c.fill();
      c.strokeStyle = '#2a2a2a'; c.lineWidth = 3;
      for (let i = 0; i <= 10; i++) { const a = Math.PI * (0.75 + i * 0.15); c.beginPath(); c.moveTo(64 + Math.cos(a) * 50, 64 + Math.sin(a) * 50); c.lineTo(64 + Math.cos(a) * 58, 64 + Math.sin(a) * 58); c.stroke(); }
      c.strokeStyle = '#a3241c'; c.lineWidth = 4; c.beginPath(); c.moveTo(64, 64); c.lineTo(64 + Math.cos(-0.6) * 46, 64 + Math.sin(-0.6) * 46); c.stroke();
    }),
  });
  const gauge = cylinder(0.034, 0.02, steel, 28);
  gauge.rotation.x = Math.PI / 2;
  g.add(at(gauge, 0, 0.33, 0.196));
  const face = new Mesh(new CylinderGeometry(0.029, 0.029, 0.002, 28), dial);
  face.rotation.set(Math.PI / 2, Math.PI / 2, 0);
  g.add(at(face, 0, 0.33, 0.207));
  for (const x of [-0.24, -0.06, 0.06, 0.24]) {
    const b = cylinder(0.011, 0.012, dark, 14);
    b.rotation.x = Math.PI / 2;
    g.add(at(b, x, 0.37, 0.196));
  }
  g.add(cord([[0.3, 0.33, 0.17], [0.33, 0.32, 0.22], [0.345, 0.25, 0.26], [0.35, 0.14, 0.28], [0.352, 0.1, 0.285]], 0.006, 0xb9bdc2));
  const knob = cylinder(0.02, 0.03, black, 16);
  g.add(at(knob, 0.3, 0.4, 0.16));
  return g;
}

/** Burr grinder with a hopper of beans. Base at y = 0, chute toward +Z. */
export function grinder(): Group {
  const g = new Group();
  const black = plain(0x18191b, 0.38, 0.4);
  const steel = plain(0xb9bdc2, 0.25, 1);
  g.add(at(slab(0.18, 0.05, 0.24, black, 0.01), 0, 0.025, 0.02));
  g.add(at(cylinder(0.065, 0.3, black, 28), 0, 0.2, -0.03));
  g.add(at(slab(0.08, 0.04, 0.08, steel, 0.006), 0, 0.22, 0.05));
  g.add(at(lathe([[0.04, 0], [0.068, 0.0], [0.07, 0.02], [0.062, 0.03]], steel), 0, 0.35, -0.03));
  const hopper = new MeshPhysicalMaterial({ color: 0x8a5a33, roughness: 0.1, transparent: true, opacity: 0.45, depthWrite: false, envMapIntensity: 1.2, side: DoubleSide });
  g.add(at(lathe([[0.03, 0], [0.05, 0.02], [0.085, 0.16], [0.087, 0.18]], hopper), 0, 0.38, -0.03));
  g.add(at(lathe([[0, 0], [0.03, 0], [0.05, 0.02], [0.078, 0.12], [0, 0.135]], plain(0x2e1a0e, 0.7)), 0, 0.381, -0.03));
  g.add(at(cylinder(0.09, 0.012, black, 28), 0, 0.567, -0.03));
  // The dosing cup waiting under the chute.
  g.add(at(lathe([[0, 0], [0.03, 0], [0.032, 0.05], [0.03, 0.05], [0.028, 0.004], [0, 0.004]], steel), 0, 0.05, 0.08));
  return g;
}

/**
 * Glass pastry case: dark wood plinth, brass corners, two glass shelves and a warm
 * light along the top. Returns where the shelves are, in local space.
 */
export function pastryCase(w: number, d: number, h: number, wood: MeshStandardMaterial): { group: Group; floor: number; shelf: number; glow: MeshStandardMaterial; front: number } {
  const g = new Group();
  const brass = plain(0xb08d57, 0.3, 1);
  // Thin, nearly clear glass: a strong reflection turns each pane into a pale sheet.
  const glass = new MeshPhysicalMaterial({ color: 0xe8f1ee, roughness: 0.05, transparent: true, opacity: 0.035, depthWrite: false, envMapIntensity: 0.45, clearcoat: 0.25, side: DoubleSide });
  const plinth = 0.06;
  g.add(at(slab(w, plinth, d, wood, 0.008), 0, plinth / 2, 0));
  const panes: [number, number, number, number, number, number][] = [
    [w - 0.01, h, 0.006, 0, plinth + h / 2, d / 2 - 0.004], [w - 0.01, h, 0.006, 0, plinth + h / 2, -d / 2 + 0.004],
    [0.006, h, d - 0.01, -w / 2 + 0.004, plinth + h / 2, 0], [0.006, h, d - 0.01, w / 2 - 0.004, plinth + h / 2, 0],
    [w - 0.01, 0.006, d - 0.01, 0, plinth + h, 0],
  ];
  for (const [pw, ph, pd, x, y, z] of panes) {
    const m = new Mesh(new PlaneGeometry(1, 1), glass);
    if (pd < 0.01) { m.scale.set(pw, ph, 1); } else if (pw < 0.01) { m.scale.set(pd, ph, 1); m.rotation.y = Math.PI / 2; } else { m.scale.set(pw, pd, 1); m.rotation.x = Math.PI / 2; }
    g.add(at(m, x, y, z));
  }
  for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) g.add(at(slab(0.014, h, 0.014, brass, 0.003), x, plinth + h / 2, z));
  for (const z of [-d / 2, d / 2]) g.add(at(slab(w + 0.014, 0.014, 0.014, brass, 0.003), 0, plinth + h, z));
  for (const x of [-w / 2, w / 2]) g.add(at(slab(0.014, 0.014, d, brass, 0.003), x, plinth + h, 0));
  const shelfY = plinth + h * 0.52;
  const shelf = new Mesh(new PlaneGeometry(w - 0.03, d - 0.03), new MeshPhysicalMaterial({ color: 0xcfdcd6, roughness: 0.08, transparent: true, opacity: 0.09, depthWrite: false, envMapIntensity: 0.5, side: DoubleSide }));
  shelf.rotation.x = -Math.PI / 2;
  g.add(at(shelf, 0, shelfY, 0));
  for (const x of [-w / 2 + 0.02, w / 2 - 0.02]) g.add(at(slab(0.01, 0.01, d - 0.03, brass, 0.002), x, shelfY - 0.006, 0));
  // Paper doilies on the plinth.
  const doily = plain(0x857b6e, 0.92);
  g.add(at(slab(w - 0.04, 0.002, d - 0.06, doily, 0.0008), 0, plinth + 0.001, 0));
  const glow = new MeshStandardMaterial({ color: 0x221a10, emissive: 0xffc98a, emissiveIntensity: 2.2, roughness: 0.6 });
  const strip = new Mesh(new PlaneGeometry(w - 0.06, 0.012), glow);
  strip.rotation.x = Math.PI / 2;
  g.add(at(strip, 0, plinth + h - 0.006, -d / 2 + 0.05));
  return { group: g, floor: plinth + 0.002, shelf: shelfY + 0.001, glow, front: d / 2 };
}

const shared = new Map<string, Material>();
function once<T extends Material>(key: string, make: () => T): T {
  let m = shared.get(key);
  if (!m) shared.set(key, m = make());
  return m as T;
}

/** A jar with a wooden lid and something inside, base at y = 0. */
export function jar(r: number, h: number, fill: number, contents: number, random: () => number): Group {
  const g = new Group();
  const glass = once('jar', () => new MeshPhysicalMaterial({ color: 0xe6efe9, roughness: 0.05, transparent: true, opacity: 0.28, depthWrite: false, envMapIntensity: 1.6, side: DoubleSide, clearcoat: 1 }));
  g.add(lathe([[0, 0.002], [r * 0.92, 0], [r, 0.012], [r, h * 0.9], [r * 0.86, h * 0.97], [r * 0.86, h]], glass, 28));
  const inside = lathe([[0, 0.004], [r * 0.9, 0.004], [r * 0.93, h * fill * 0.9], [r * 0.6, h * fill], [0, h * fill * (1.02 + random() * 0.04)]], once(`fill${contents}`, () => plain(contents, 0.85)), 20);
  inside.castShadow = false;
  g.add(inside);
  g.add(at(cylinder(r * 0.9, 0.022, once('lid', () => plain(0x5b3b22, 0.6)), 24), 0, h + 0.009, 0));
  return g;
}

/** Syrup or oil bottle in coloured glass with a cap, base at y = 0. */
export function bottle(h: number, color: number, cap: number): Group {
  const g = new Group();
  const glass = once(`bottle${color}`, () => new MeshPhysicalMaterial({ color, roughness: 0.08, transparent: true, opacity: 0.78, envMapIntensity: 1.4, clearcoat: 1 }));
  const r = h * 0.17;
  g.add(lathe([[0, 0], [r, 0.004], [r, h * 0.62], [r * 0.4, h * 0.8], [r * 0.32, h * 0.95], [0, h * 0.95]], glass, 24));
  g.add(at(cylinder(r * 0.36, h * 0.07, once(`cap${cap}`, () => plain(cap, 0.4, 0.6)), 16), 0, h * 0.98, 0));
  const label = new Mesh(new CylinderGeometry(r * 1.01, r * 1.01, h * 0.24, 24, 1, true, -0.9, 1.8), once('label', () => plain(0xe8dcc0, 0.8)));
  g.add(at(label, 0, h * 0.32, 0));
  return g;
}

/** Chalk menu: wooden frame, slate and hand lettering. Faces +Z, centred. */
export function menuBoard(w: number, h: number, frame: MeshStandardMaterial): Group {
  const g = new Group();
  const tex = painted(1024, Math.round(1024 * h / w), (c) => {
    const W = c.canvas.width;
    const H = c.canvas.height;
    const bg = c.createRadialGradient(W * 0.45, H * 0.4, 50, W / 2, H / 2, W * 0.75);
    bg.addColorStop(0, '#2f3431');
    bg.addColorStop(1, '#1a1d1c');
    c.fillStyle = bg;
    c.fillRect(0, 0, W, H);
    const random = seeded(31);
    // Old chalk, wiped but not gone.
    for (let i = 0; i < 90; i++) {
      c.globalAlpha = 0.025 + random() * 0.04;
      c.fillStyle = '#d9d6cc';
      c.beginPath();
      c.ellipse(random() * W, random() * H, 40 + random() * 140, 10 + random() * 30, random() * 3, 0, 7);
      c.fill();
    }
    c.globalAlpha = 1;
    const chalk = (text: string, x: number, y: number, size: number, colour = '#ece7da', align: CanvasTextAlign = 'left', font = 'Georgia, serif'): void => {
      c.font = `${size}px ${font}`;
      c.textAlign = align;
      c.fillStyle = colour;
      for (let k = 0; k < 3; k++) { c.globalAlpha = 0.33; c.fillText(text, x + (random() - 0.5) * 2, y + (random() - 0.5) * 2); }
      c.globalAlpha = 1;
    };
    chalk('Saffron Café', W / 2, H * 0.17, 78, '#f0c15a', 'center', 'italic Georgia, serif');
    c.strokeStyle = 'rgba(236,231,218,0.5)';
    c.lineWidth = 3;
    c.beginPath(); c.moveTo(W * 0.3, H * 0.22); c.bezierCurveTo(W * 0.4, H * 0.24, W * 0.6, H * 0.2, W * 0.7, H * 0.22); c.stroke();
    const items: [string, string][] = [['Espresso', '2.40'], ['Cardamom latte', '3.80'], ['Saffron milk tea', '3.60'], ['Mint tea', '2.80'], ['Croissant', '2.50'], ['Carrot cake', '3.90'], ['Rosewater shortbread', '1.90']];
    items.forEach(([name, price], i) => {
      const y = H * 0.33 + i * H * 0.088;
      chalk(name, W * 0.12, y, 40);
      chalk(price, W * 0.88, y, 40, '#ece7da', 'right');
      c.globalAlpha = 0.25;
      c.fillStyle = '#ece7da';
      for (let x = W * 0.12 + c.measureText(name).width + 18; x < W * 0.8; x += 14) c.fillRect(x, y - 6, 4, 3);
      c.globalAlpha = 1;
    });
    // A small cup drawn in the corner.
    c.strokeStyle = 'rgba(240,193,90,0.8)';
    c.lineWidth = 4;
    c.beginPath(); c.moveTo(W * 0.08, H * 0.92); c.lineTo(W * 0.11, H * 0.99); c.lineTo(W * 0.17, H * 0.99); c.lineTo(W * 0.2, H * 0.92); c.stroke();
    c.beginPath(); c.arc(W * 0.21, H * 0.95, 16, -1.2, 1.4); c.stroke();
  });
  const slate = new Mesh(new PlaneGeometry(w, h), new MeshStandardMaterial({ map: tex, roughness: 0.92, envMapIntensity: 0.2 }));
  slate.receiveShadow = true;
  g.add(at(slate, 0, 0, 0.012));
  const t = 0.05;
  g.add(at(slab(w + t * 2, t, 0.03, frame, 0.006), 0, h / 2 + t / 2, 0.012), at(slab(w + t * 2, t, 0.03, frame, 0.006), 0, -h / 2 - t / 2, 0.012));
  g.add(at(slab(t, h, 0.03, frame, 0.006), -w / 2 - t / 2, 0, 0.012), at(slab(t, h, 0.03, frame, 0.006), w / 2 + t / 2, 0, 0.012));
  g.add(at(slab(w, h, 0.01, plain(0x151515, 0.9), 0.002), 0, 0, 0.003));
  return g;
}

export interface GlazedDoor {
  group: Group;
  leaf: Group;
  /** Push bar centre on the inside, in leaf space. */
  handle: [number, number, number];
  open: (amount: number) => void;
}

/**
 * Shop door with a large glass panel. Hinged on +X, it swings outward (toward +Z of
 * its own space). The pane material is passed in so it can show the rain.
 */
export function glazedDoor(w: number, h: number, frame: MeshStandardMaterial, pane: Material, brass: MeshStandardMaterial, sign: CanvasTexture, back: CanvasTexture): GlazedDoor {
  const group = new Group();
  const leaf = new Group();
  leaf.position.set(w / 2, 0, 0);
  const stile = 0.085;
  const lw = w - 0.01;
  const piece = (pw: number, ph: number, x: number, y: number): void => { leaf.add(at(slab(pw, ph, 0.045, frame, 0.006), -lw + x, y, 0)); };
  piece(stile, h - 0.01, stile / 2, h / 2);
  piece(stile, h - 0.01, lw - stile / 2, h / 2);
  piece(lw, 0.11, lw / 2, h - 0.06);
  piece(lw, 0.26, lw / 2, 0.135);
  piece(lw, 0.06, lw / 2, 1.0);
  const gw = lw - stile * 2;
  const glassH = h - 0.11 - 0.26 - 0.012;
  const glass = new Mesh(new PlaneGeometry(gw, glassH), pane);
  leaf.add(at(glass, -lw / 2, 0.26 + glassH / 2 + 0.002, 0));
  // Push bars inside and out.
  for (const side of [-1, 1]) {
    const bar = rod(0.012, 0.42, brass);
    leaf.add(at(bar, -lw + 0.12, 1.02, side * 0.065));
    for (const y of [0.85, 1.19]) {
      const stem = cylinder(0.008, 0.045, brass, 10);
      stem.rotation.x = Math.PI / 2;
      leaf.add(at(stem, -lw + 0.12, y, side * 0.04));
    }
  }
  // A small hanging sign: one face turned to the room, the other to the street.
  const card = (map: CanvasTexture, z: number, yaw: number): void => {
    leaf.add(at(new Mesh(new PlaneGeometry(0.24, 0.12), new MeshStandardMaterial({ map, roughness: 0.7 })), -lw / 2, 1.62, z, yaw));
  };
  card(sign, -0.03, Math.PI);
  card(back, -0.026, 0);
  leaf.add(cord([[-lw / 2 - 0.1, 1.68, -0.03], [-lw / 2, 1.8, -0.03], [-lw / 2 + 0.1, 1.68, -0.03]], 0.0015, 0x8a7350));
  group.add(leaf);
  const t = 0.075;
  group.add(at(slab(t, h + t, 0.12, frame, 0.008), -w / 2 - t / 2, (h + t) / 2, 0), at(slab(t, h + t, 0.12, frame, 0.008), w / 2 + t / 2, (h + t) / 2, 0));
  group.add(at(slab(w + t * 2, t, 0.12, frame, 0.008), 0, h + t / 2, 0));
  group.add(at(slab(w + t * 2, 0.02, 0.2, plain(0x6d6a63, 0.5, 0.6), 0.004), 0, 0.01, 0.02));
  return { group, leaf, handle: [-lw + 0.12, 1.02, -0.077], open: (a) => { leaf.rotation.y = a; } };
}

/** Sheet of paper that folds itself around a book lying cover up (book space: Z up). */
export interface Wrapper { group: Group; fold: (sides: number, ends: number) => void; tips: { left: Group; right: Group; near: Group; far: Group } }

export function wrapper(bw: number, bh: number, bt: number, material: MeshStandardMaterial): Wrapper {
  const group = new Group();
  const lift = 0.0006;
  const base = new Mesh(new PlaneGeometry(bw + 0.006, bh + 0.006), material);
  base.position.z = -lift;
  base.receiveShadow = true;
  group.add(base);
  const side = bt + 0.004;
  const flapX = bw * 0.62;
  const flapY = bh * 0.42;
  const panel = (w: number, h: number): Mesh => {
    const g = new PlaneGeometry(w, h);
    g.translate(0, h / 2, 0);
    const m = new Mesh(g, material);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  };
  // Each flap is a short wall up the side of the book and a longer leaf over the top.
  const flap = (along: number, over: number, extra: number): { root: Group; top: Group; tip: Group } => {
    const root = new Group();
    root.add(panel(along, side + extra));
    const top = new Group();
    top.position.y = side + extra;
    top.add(panel(along, over));
    const tip = new Group();
    tip.position.y = over;
    top.add(tip);
    root.add(top);
    return { root, top, tip };
  };
  const make = (along: number, over: number, extra: number, x: number, y: number, yaw: number) => {
    const f = flap(along, over, extra);
    // Orient so local +Y of the flap first points outward across the table.
    const holder = new Group();
    holder.position.set(x, y, -lift);
    holder.rotation.z = yaw;
    holder.add(f.root);
    group.add(holder);
    return f;
  };
  const right = make(bh + 0.004, flapX, 0, bw / 2 + 0.002, 0, -Math.PI / 2);
  const left = make(bh + 0.004, flapX - 0.01, 0.0015, -bw / 2 - 0.002, 0, Math.PI / 2);
  const near = make(bw + 0.014, flapY, 0.003, 0, -bh / 2 - 0.002, Math.PI);
  const far = make(bw + 0.014, flapY - 0.005, 0.0045, 0, bh / 2 + 0.002, 0);
  const fold = (sides: number, ends: number): void => {
    for (const [f, k] of [[right, sides], [left, Math.max(0, sides * 1.15 - 0.15)], [near, ends], [far, Math.max(0, ends * 1.15 - 0.15)]] as const) {
      const a = Math.min(k * 2, 1);
      const b = Math.max(0, k * 2 - 1);
      f.root.rotation.x = (Math.PI / 2) * a;
      f.top.rotation.x = (Math.PI / 2) * b;
    }
  };
  fold(0, 0);
  return { group, fold, tips: { left: left.tip, right: right.tip, near: near.tip, far: far.tip } };
}

/** Falling rain lit by the street, as one batch of short streaks. */
export function rainStreaks(x0: number, x1: number, z0: number, z1: number, top: number, count: number): { mesh: LineSegments; update: (t: number) => void; material: LineBasicMaterial } {
  const random = seeded(77);
  const seeds = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) { seeds[i * 3] = x0 + random() * (x1 - x0); seeds[i * 3 + 1] = random(); seeds[i * 3 + 2] = z0 + random() * (z1 - z0); }
  const pos = new Float32Array(count * 6);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(pos, 3));
  const material = new LineBasicMaterial({ color: 0xb8b0a0, transparent: true, opacity: 0.1, blending: AdditiveBlending, depthWrite: false });
  const mesh = new LineSegments(geometry, material);
  mesh.frustumCulled = false;
  const update = (t: number): void => {
    const p = geometry.attributes.position as Float32BufferAttribute;
    for (let i = 0; i < count; i++) {
      const y = top * (1 - ((seeds[i * 3 + 1] + t * (1.6 + (i % 7) * 0.05)) % 1));
      const x = seeds[i * 3] + y * 0.06;
      const z = seeds[i * 3 + 2];
      p.setXYZ(i * 2, x, y, z);
      p.setXYZ(i * 2 + 1, x + 0.006, y - 0.13, z);
    }
    p.needsUpdate = true;
  };
  update(0);
  return { mesh, update, material };
}

/** A filament bulb, glowing on its own. */
export function bulb(material: MeshStandardMaterial): Mesh {
  const m = new Mesh(new SphereGeometry(0.034, 20, 14), material);
  m.scale.y = 1.25;
  return m;
}

/** Thin dark ring left by a warm cup, as a soft decal lying on a surface. */
export function cupRing(radius: number): Mesh {
  const tex = painted(256, 256, (c) => {
    c.clearRect(0, 0, 256, 256);
    const g = c.createRadialGradient(128, 128, 90, 128, 128, 124);
    g.addColorStop(0, 'rgba(40,24,12,0)');
    g.addColorStop(0.5, 'rgba(30,16,8,0.75)');
    g.addColorStop(0.75, 'rgba(24,12,6,0.95)');
    g.addColorStop(1, 'rgba(40,24,12,0)');
    c.fillStyle = g;
    c.beginPath(); c.arc(128, 128, 126, 0, 7); c.fill();
    // Broken in one place where the cup was lifted unevenly.
    c.globalCompositeOperation = 'destination-out';
    c.fillStyle = 'rgba(0,0,0,0.7)';
    c.beginPath(); c.ellipse(210, 70, 30, 18, 0.7, 0, 7); c.fill();
  });
  const m = new Mesh(new PlaneGeometry(radius * 2, radius * 2), new MeshPhysicalMaterial({
    map: tex, transparent: true, depthWrite: false, roughness: 0.18, clearcoat: 0.6, envMapIntensity: 1.1, polygonOffset: true, polygonOffsetFactor: -2,
  }));
  m.rotation.x = -Math.PI / 2;
  m.receiveShadow = true;
  return m;
}

/** A coat hook rail with brass hooks, facing +Z. */
export function hookRail(length: number, wood: MeshStandardMaterial, brass: MeshStandardMaterial): Group {
  const g = new Group();
  g.add(at(slab(length, 0.09, 0.022, wood, 0.005), 0, 0, 0.011));
  for (let i = 0; i < 4; i++) {
    const hook = new Mesh(new TorusGeometry(0.022, 0.005, 8, 16, Math.PI), brass);
    hook.rotation.set(0, Math.PI / 2, Math.PI / 2);
    g.add(at(hook, -length / 2 + 0.1 + (i * (length - 0.2)) / 3, -0.01, 0.045));
  }
  return g;
}
