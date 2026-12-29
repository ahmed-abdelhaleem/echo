import { BoxGeometry, CylinderGeometry, Group, LatheGeometry, Mesh, SphereGeometry, TorusGeometry, Vector2, type BufferGeometry } from 'three';
import { grip, type Grip, type HoldPose, type ItemSpec } from '../../play/item';
import type { Part, Props } from '../shared/kit';

/*
 * The small things Siwa's stories put in people's hands: date boxes and baskets, tea glasses,
 * the pot, a blanket, a note. Each is one mesh on the place's shared prop materials. Sizes
 * are real: a tea glass is 8 cm tall, a date box 30 cm long.
 */

const box = (w: number, h: number, d: number): BoxGeometry => new BoxGeometry(w, h, d);
const cyl = (rt: number, rb: number, h: number, seg = 12): CylinderGeometry => new CylinderGeometry(rt, rb, h, seg);
const lathe = (pts: [number, number][], seg = 14): LatheGeometry => new LatheGeometry(pts.map(([r, y]) => new Vector2(r, y)), seg);

export const COLOURS = {
  carton: 0xd9c49a, print: 0x6a3a1e, twine: 0x8a6a40, date: 0x4a2416, dateLight: 0x6a3418, glass: 0xd8e4e0, tea: 0x8a2a12, teaSweet: 0x9c3a14,
  tin: 0xb8bcbc, enamel: 0x2f5f8f, frond: 0xb49a6a, frondDark: 0x8a7246, wood: 0x6e5a43, woodLight: 0x8a7458, blanket: 0x7a2420, blanketBand: 0xd9a63a,
  note: 0xc9b8a0, rope: 0xa88c5c, mud: 0xb9a78c, salt: 0xeeeeea, steel: 0x8c9294, cloth: 0x4a6fa5,
} as const;

// ---------------------------------------------------------------- dates

/** A box of soft dates tied with twine, a loop on top to carry it by. 30 x 7 x 20 cm. */
export function dateBox(p: Props, id = 'date-box'): ItemSpec {
  const g = new Group();
  const loop = new TorusGeometry(0.05, 0.005, 6, 12, Math.PI);
  const parts: Part[] = [
    p.part(box(0.3, 0.07, 0.2), COLOURS.carton, 0, 0.035),
    p.part(box(0.18, 0.002, 0.1), COLOURS.print, 0.03, 0.071, 0),
    p.part(box(0.305, 0.004, 0.012), COLOURS.twine, 0, 0.072),
    p.part(box(0.012, 0.004, 0.205), COLOURS.twine, 0, 0.072),
    p.part(loop, COLOURS.twine, 0, 0.074, 0),
  ];
  g.add(p.solid(parts));
  return {
    id, object: g, burden: 0.9, zoom: 36, liftHeight: 0.03,
    shape: { kind: 'box', min: [-0.02, 0.1, -0.006], max: [0.02, 0.13, 0.006] },
    main: DATE_BOX_GRIP, inspect: DATE_BOX_HELD, carry: DATE_BOX_HELD,
  };
}
/** Fingers through the twine loop, palm down. */
export const DATE_BOX_GRIP: Grip = grip([0, 0.122, 0], [1, 0, 0], [0, -1, 0], 'wrap', [0, 1, 0]);
/** Somebody else's hand on the same loop, beside the first. */
export const DATE_BOX_TAKE: Grip = grip([0.055, 0.118, 0], [1, 0, 0], [0, -1, 0], 'wrap', [0, 1, 0]);
/** Hanging from the hand at the side, long side along the leg. */
export const DATE_BOX_HELD: HoldPose = { right: 0.25, up: -0.62, forward: 0.06, pitch: 0, yaw: Math.PI / 2 };

/** A stack of date boxes for a shelf or the counter, `n` high. */
export function dateStack(p: Props, n: number, tint: number = COLOURS.carton): Mesh {
  const parts: Part[] = [];
  for (let i = 0; i < n; i++) {
    parts.push(p.part(box(0.3, 0.07, 0.2), i % 2 ? tint : COLOURS.carton, (i % 2) * 0.01, 0.035 + i * 0.071, 0, 0, (i % 3) * 0.03));
    parts.push(p.part(box(0.305, 0.004, 0.012), COLOURS.twine, (i % 2) * 0.01, 0.071 + i * 0.071, 0));
  }
  return p.solid(parts);
}

/** A palm-frond basket of dates with a handle arc: carried by the handle like a bag. Handle top 0.3 m. */
export function basket(p: Props, id = 'basket'): ItemSpec {
  const g = new Group();
  const body = lathe([[0, 0], [0.12, 0.005], [0.15, 0.06], [0.16, 0.14], [0.165, 0.16]], 16);
  const handle = new TorusGeometry(0.15, 0.008, 6, 16, Math.PI);
  const parts: Part[] = [p.part(body, COLOURS.frond, 0, 0)];
  for (let i = 0; i < 9; i++) {
    const d = new SphereGeometry(0.03, 7, 5);
    d.scale(0.75, 0.6, 1.25);
    parts.push(p.part(d, i % 2 ? COLOURS.date : COLOURS.dateLight, Math.sin(i * 2.4) * 0.08, 0.15 + (i % 3) * 0.012, Math.cos(i * 2.4) * 0.08, 0, i));
  }
  for (const y of [0.05, 0.1]) parts.push(p.part(new TorusGeometry(0.155 - (0.1 - y) * 0.2, 0.006, 5, 20).rotateX(Math.PI / 2), COLOURS.frondDark, 0, y, 0));
  parts.push(p.part(handle, COLOURS.frondDark, 0, 0.16, 0));
  g.add(p.solid(parts));
  return {
    id, object: g, burden: 0.85, zoom: 40, liftHeight: 0.03,
    shape: { kind: 'box', min: [-0.015, 0.3, -0.008], max: [0.015, 0.32, 0.008] },
    main: BASKET_GRIP, inspect: BASKET_HELD, carry: BASKET_HELD,
  };
}
export const BASKET_GRIP: Grip = grip([0, 0.31, 0], [1, 0, 0], [0, -1, 0], 'wrap', [0, 1, 0]);
/** Where someone else takes the basket: the same handle, from the other side. */
export const BASKET_TAKE: Grip = grip([0.03, 0.31, 0], [-1, 0, 0], [0, -1, 0], 'wrap', [0, 1, 0]);
export const BASKET_HELD: HoldPose = { right: 0.26, up: -0.72, forward: 0.08, pitch: 0, yaw: Math.PI / 2 };
/** Held out over a wall or across a gateway, at the height of the wall's top. */
export const BASKET_OUT: HoldPose = { right: 0.12, up: -0.5, forward: 0.42, pitch: 0, yaw: Math.PI / 2 };

/** One date on a flat palm, for a donkey. */
export function date(p: Props): ItemSpec {
  const g = new Group();
  const d = new SphereGeometry(0.012, 8, 6);
  d.scale(0.8, 0.7, 1.6);
  g.add(p.solid([p.part(d, COLOURS.date, 0, 0.01, 0)]));
  return {
    id: 'date', object: g, zoom: 24, shape: { kind: 'box', min: [-0.012, 0, -0.02], max: [0.012, 0.02, 0.02] },
    main: grip([0, -0.004, 0], [0, 0, -1], [0, 1, 0], 'plate', [0, -1, 0]),
    inspect: { right: 0.06, up: -0.15, forward: 0.32, pitch: 0 },
    carry: { right: 0.12, up: -0.3, forward: 0.25, pitch: 0 },
  };
}

// ---------------------------------------------------------------- tea

/** A small tea glass, 8 cm, with tea in it to `fill` (0..1). The tea is a child named 'tea' that can be scaled. */
export function teaGlass(p: Props, id = 'tea-glass', fill = 0.85, tea: number = COLOURS.tea): ItemSpec {
  const g = new Group();
  const shell = p.solid([p.part(lathe([[0.019, 0], [0.024, 0.004], [0.028, 0.08], [0.0275, 0.08], [0.023, 0.006], [0, 0.006]], 12), COLOURS.glass)]);
  shell.castShadow = false;
  const liquid = p.solid([p.part(cyl(0.025, 0.021, 0.072, 12), tea, 0, 0.036)]);
  liquid.name = 'tea';
  liquid.position.y = 0.006;
  liquid.scale.y = Math.max(fill, 0.001);
  liquid.castShadow = false;
  g.add(shell, liquid);
  return {
    id, object: g, zoom: 28, shape: { kind: 'cylinder', radius: 0.026, y0: 0, y1: 0.08 },
    main: GLASS_GRIP, inspect: GLASS_HELD, carry: GLASS_HELD,
  };
}
/** Fingers round the glass near the top, where it is not hot, thumb toward the body. */
export const GLASS_GRIP: Grip = grip([0.03, 0.06, 0], [0, 0.1, -1], [-1, 0, 0], 'mug', [1, 0, 0]);
/** The other side, for whoever takes it from a hand. */
export const GLASS_TAKE: Grip = grip([-0.03, 0.06, 0], [0, 0.1, 1], [1, 0, 0], 'mug', [-1, 0, 0]);
export const GLASS_HELD: HoldPose = { right: 0.14, up: -0.26, forward: 0.3, pitch: 0, yaw: -0.5 };
/** Raised to the mouth. */
export const GLASS_DRINK: HoldPose = { right: 0.03, up: 0.16, forward: 0.18, pitch: -0.55, yaw: -0.2 };

/** How full a glass is, 0..1. */
export function fillOf(spec: ItemSpec): number { return spec.object.getObjectByName('tea')?.scale.y ?? 0; }
export function setFill(spec: ItemSpec | Group, k: number): void {
  const o = ('object' in spec ? spec.object : spec).getObjectByName('tea');
  if (!o) return;
  o.scale.y = Math.max(0.001, Math.min(1, k));
  o.visible = k > 0.01;
}

/** A tin tray with room for three glasses. */
export function tray(p: Props): Mesh {
  return p.solid([p.part(cyl(0.17, 0.165, 0.012, 24), COLOURS.tin, 0, 0.006), p.part(new TorusGeometry(0.17, 0.006, 5, 24).rotateX(Math.PI / 2), COLOURS.tin, 0, 0.014)]);
}

/** A small enamelled tea pot, spout toward +Z, handle toward -Z. Its origin is under the handle's grip. */
export function teapot(p: Props): Group {
  const g = new Group();
  const body = lathe([[0, 0], [0.055, 0.004], [0.07, 0.04], [0.064, 0.085], [0.034, 0.11], [0.03, 0.125], [0.0, 0.13]], 16);
  const spout = cyl(0.007, 0.014, 0.12, 8);
  const handle = new TorusGeometry(0.045, 0.007, 6, 12, Math.PI);
  const mesh = p.solid([
    p.part(body, COLOURS.enamel, 0, 0),
    p.part(spout, COLOURS.enamel, 0, 0.085, 0.1, 0.9),
    p.part(handle, 0x1e1e1e, 0, 0.07, -0.07, 0, Math.PI / 2, Math.PI / 2),
    p.part(cyl(0.012, 0.012, 0.012, 8), 0x1e1e1e, 0, 0.135, 0),
  ]);
  // The grip is the handle's middle: the pot hangs from there.
  mesh.position.set(0, -0.07, 0.11);
  g.add(mesh);
  return g;
}
/** Where the spout's tip is, in the pot's own space. */
export const SPOUT = { x: 0, y: 0.06, z: 0.27 } as const;

/** A stream of tea, a unit-tall thin cylinder from its top down: scale y to the drop. */
export function stream(p: Props): Mesh {
  const m = p.solid([p.part(cyl(0.0035, 0.0028, 1, 6), COLOURS.teaSweet, 0, -0.5)]);
  m.castShadow = false;
  m.visible = false;
  return m;
}

/** A low wooden tea table, seated hand height. */
export function teaTable(p: Props, top = 0.62): Mesh {
  const parts: Part[] = [p.part(box(0.5, 0.03, 0.4), COLOURS.wood, 0, top - 0.015)];
  for (const [x, z] of [[-0.21, -0.16], [0.21, -0.16], [-0.21, 0.16], [0.21, 0.16]]) parts.push(p.part(box(0.035, top - 0.03, 0.035), COLOURS.wood, x, (top - 0.03) / 2, z));
  return p.solid(parts);
}

// ---------------------------------------------------------------- work and camp

/** A folded wool blanket, held in front with one hand under it. */
export function blanket(p: Props): ItemSpec {
  const g = new Group();
  g.add(p.solid([
    p.part(box(0.42, 0.11, 0.3), COLOURS.blanket, 0, 0.055),
    p.part(box(0.425, 0.02, 0.06), COLOURS.blanketBand, 0, 0.06, 0.08),
    p.part(box(0.425, 0.02, 0.06), COLOURS.blanketBand, 0, 0.06, -0.08),
  ]));
  return {
    id: 'blanket', object: g, burden: 0.95, zoom: 40, liftHeight: 0.04,
    shape: { kind: 'box', min: [-0.21, 0, -0.15], max: [0.21, 0.11, 0.15] },
    main: grip([0.19, 0.055, 0], [0, 0, 1], [-1, 0, 0], 'plate', [1, 0, 0]),
    inspect: BLANKET_HELD, carry: BLANKET_HELD,
  };
}
export const BLANKET_HELD: HoldPose = { right: 0.06, up: -0.38, forward: 0.3, pitch: 0, yaw: Math.PI / 2 };
export const BLANKET_TAKE: Grip = grip([-0.19, 0.055, 0], [0, 0, -1], [1, 0, 0], 'plate', [-1, 0, 0]);

/** The blanket round somebody's shoulders, to hang off their chest bone: a draped shell. */
export function wrap(p: Props): Mesh {
  const shell = lathe([[0.1, 0.12], [0.2, 0.06], [0.25, -0.12], [0.27, -0.42], [0.26, -0.5]], 18);
  const m = p.solid([p.part(shell, COLOURS.blanket, 0, 0), p.part(new TorusGeometry(0.262, 0.012, 5, 20).rotateX(Math.PI / 2), COLOURS.blanketBand, 0, -0.3)]);
  m.castShadow = true;
  return m;
}

/** A banknote, folded once. */
export function note(p: Props): ItemSpec {
  const g = new Group();
  g.add(p.solid([p.part(box(0.08, 0.003, 0.065), COLOURS.note, 0, 0.0015), p.part(box(0.05, 0.0035, 0.004), 0x6a5a40, 0, 0.002, 0.01)]));
  return {
    id: 'note', object: g, zoom: 24, shape: { kind: 'box', min: [-0.04, 0, -0.033], max: [0.04, 0.004, 0.033] },
    main: grip([0.02, 0.0, 0], [0, 0, -1], [0, -1, 0], 'plate', [0, 1, 0]),
    inspect: NOTE_OUT, carry: NOTE_OUT,
  };
}
/** Held out between finger and thumb. */
export const NOTE_OUT: HoldPose = { right: 0.12, up: -0.3, forward: 0.42, pitch: 0 };
export const NOTE_TAKE: Grip = grip([-0.03, 0.0, 0], [0, 0, 1], [0, -1, 0], 'plate', [0, 1, 0]);
export const NOTE_KEPT: HoldPose = { right: 0.14, up: -0.5, forward: 0.12, pitch: 0 };
/** Side by side on a bench: held out toward the neighbour on the left, and put away sitting down. */
export const NOTE_ACROSS: HoldPose = { right: -0.14, up: -0.52, forward: 0.36, pitch: 0 };
export const NOTE_KEPT_SEATED: HoldPose = { right: 0.14, up: -0.62, forward: 0.2, pitch: 0 };

/** A coil of palm-fibre rope on the trestle, and the strand being twisted, along +X. */
export function rope(p: Props, length = 1.6): { coil: Mesh; strand: Mesh } {
  const coil = p.solid([0, 1, 2].map((i) => p.part(new TorusGeometry(0.11 - i * 0.008, 0.012, 6, 18).rotateX(Math.PI / 2), COLOURS.rope, 0, 0.012 + i * 0.022, 0)));
  const strand = p.solid([p.part(cyl(0.007, 0.007, length, 6), COLOURS.rope, length / 2, 0, 0, 0, 0, Math.PI / 2)]);
  return { coil, strand };
}

/** A mat of plaited palm-leaf strips half done, on the trestle. */
export function plait(p: Props): Mesh {
  const parts: Part[] = [p.part(box(0.5, 0.008, 0.32), COLOURS.frond, 0, 0.004)];
  for (let i = 0; i < 7; i++) parts.push(p.part(box(0.025, 0.004, 0.38), i % 2 ? COLOURS.frondDark : COLOURS.frond, -0.21 + i * 0.07, 0.01, 0.1));
  for (let i = 0; i < 5; i++) parts.push(p.part(box(0.02, 0.003, 0.3), COLOURS.frond, 0.25 + i * 0.03, 0.009, 0.33, 0, 0.3 + i * 0.1));
  return p.solid(parts);
}

/** A plain trestle table, top `top` high, `length` along X and `depth` along Z. */
export function trestle(p: Props, length: number, depth: number, top: number): Mesh {
  const parts: Part[] = [p.part(box(length, 0.04, depth), COLOURS.woodLight, 0, top - 0.02)];
  for (const x of [-length / 2 + 0.15, length / 2 - 0.15]) {
    parts.push(p.part(box(0.05, top - 0.04, 0.05), COLOURS.wood, x, (top - 0.04) / 2, -depth / 2 + 0.08, 0.12));
    parts.push(p.part(box(0.05, top - 0.04, 0.05), COLOURS.wood, x, (top - 0.04) / 2, depth / 2 - 0.08, -0.12));
  }
  return p.solid(parts);
}

/** A counter of plastered mud with a wooden top, `length` along X. */
export function counter(p: Props, length: number, depth: number, top: number): Mesh {
  return p.solid([p.part(box(length, top - 0.04, depth), COLOURS.mud, 0, (top - 0.04) / 2), p.part(box(length + 0.04, 0.04, depth + 0.06), COLOURS.wood, 0, top - 0.02)]);
}

/** Wall shelf of palm wood on two brackets, its top at `top`. */
export function shelf(p: Props, length: number, top: number): Mesh {
  return p.solid([p.part(box(length, 0.03, 0.28), COLOURS.wood, 0, top - 0.015), p.part(box(0.04, 0.2, 0.2), COLOURS.wood, -length / 2 + 0.1, top - 0.13), p.part(box(0.04, 0.2, 0.2), COLOURS.wood, length / 2 - 0.1, top - 0.13)]);
}

/** A long-handled salt saw: blade at the bottom, handle along +Y, 1.4 m. */
export function saw(p: Props): Mesh {
  return p.solid([p.part(cyl(0.016, 0.016, 1.2, 6), COLOURS.wood, 0, 0.6), p.part(box(0.004, 0.12, 0.5), COLOURS.steel, 0, -0.04, 0.18), p.part(box(0.3, 0.025, 0.025), COLOURS.wood, 0, 1.2)]);
}

/** Cut salt blocks stacked at the pool's edge. */
export function saltStack(p: Props, n: number): Mesh {
  const parts: Part[] = [];
  for (let i = 0; i < n; i++) parts.push(p.part(box(0.42, 0.22, 0.3), i % 3 ? COLOURS.salt : 0xe2e2dc, (i % 3) * 0.44 - 0.44, 0.11 + Math.floor(i / 3) * 0.225, (i % 2) * 0.02, 0, (i % 4) * 0.02));
  return p.solid(parts);
}

/** A wooden sluice board in its slot: the board slides up `lift` metres. Origin at the slot's foot. */
export function sluice(p: Props): { frame: Mesh; board: Mesh } {
  const frame = p.solid([p.part(box(0.08, 0.6, 0.12), COLOURS.mud, -0.42, 0.3), p.part(box(0.08, 0.6, 0.12), COLOURS.mud, 0.42, 0.3)]);
  const board = p.solid([p.part(box(0.78, 0.42, 0.04), COLOURS.wood, 0, 0.21), p.part(box(0.2, 0.06, 0.05), COLOURS.woodLight, 0, 0.46)]);
  return { frame, board };
}

/** A flat disc of water for a palm basin, to be raised as it fills. */
export function pool(p: Props, r: number, colour = 0x5a6a5a): Mesh {
  const m = p.solid([p.part(cyl(r, r, 0.01, 20), colour, 0, 0)], false);
  m.castShadow = false;
  return m;
}

/** A small bird (a dove), 20 cm: body, head, tail. Origin at its feet. */
export function bird(p: Props, tint = 0xa89a8a): Mesh {
  const body = new SphereGeometry(0.05, 8, 6);
  body.scale(0.8, 0.75, 1.4);
  const head = new SphereGeometry(0.026, 7, 5);
  const m = p.solid([p.part(body, tint, 0, 0.06), p.part(head, tint - 0x101010, 0, 0.1, 0.06), p.part(box(0.05, 0.01, 0.08), tint - 0x202020, 0, 0.065, -0.09), p.part(cyl(0.004, 0.003, 0.02, 4), 0xc06a3a, 0, 0.1, 0.09, Math.PI / 2)]);
  m.castShadow = false;
  return m;
}

export type { BufferGeometry };
