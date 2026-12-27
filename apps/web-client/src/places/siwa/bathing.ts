import { Vector3 } from 'three';
import type { Person } from '../../character/person';
import type { OpenBuild } from '../../open/build';
import { Wardrobe, type Dressed, type Outfit } from '../../open/clothing';
import { outfit } from '../../open/clothing-outfits';
import type { Hotspot } from '../place';
import { hashed, vary, type Mason } from './mason';
import type { Palette } from './materials';
import { POOL_LIST, SPOTS } from './plan';

/**
 * The changing screen at the salt pools: three walls of palm fronds on palm poles, open to the
 * east, a bench and a peg with a towel. Omar changes behind it into what a young man floats in
 * (swimming trousers and a T-shirt, bare arms and feet: the shared `floater` colours) and back
 * again. If he walks into the brine without changing, he is changed as he goes in (nobody floats
 * in a hoodie and jeans); once he leaves the water's edge he is in his own clothes again.
 */

const FLOAT = outfit('floater');

/** What he floats in: a T-shirt in the floater's teal on bare arms, the floater's dark swimming trousers, bare feet. */
export const BATHING: Outfit = {
  wear: ['leggings'],
  colour: { leggings: FLOAT.colour?.leggings ?? 0x1d2a3a },
  paint: [
    // Low contrast: the hoodie's dark chevron and its seams must not show through the T-shirt's one colour.
    { on: ['torso'], to: FLOAT.colour?.['swim-tunic'] ?? 0x2a6f8a, contrast: 0.25 },
    { on: ['arm', 'foot'], to: 0xb58866, contrast: 0.45 },
  ],
};

/** Out of the water and this far from every pool's edge (and from the screen), he is back in his own clothes. */
const LEAVE = 5;

/** How far (x, z) is from the nearest pool's edge, 0 inside one. */
function fromPools(x: number, z: number): number {
  let d = Infinity;
  for (const q of POOL_LIST) d = Math.min(d, Math.hypot(Math.max(q.x0 - x, 0, x - q.x1), Math.max(q.z0 - z, 0, z - q.z1)));
  return d;
}

export interface Bathing {
  hotspot: Hotspot;
  /** Is he in his bathing things? */
  readonly dressed: boolean;
  /** Every frame: `floating` while the brine holds him. */
  update(who: Person, floating: boolean): void;
  /** His own clothes again, at once. */
  reset(): void;
}

export function bathing(b: OpenBuild, p: Palette, m: Mason, me: () => Person | null): Bathing {
  const s = SPOTS.changingScreen;
  const r = hashed(4117);
  // Local frame: the screen opens toward +x (east); its back wall is on the west.
  const W = 1.7;
  const D = 1.5;
  const H = 1.95;
  const at = (lx: number, lz: number): [number, number] => [s.x + lx, s.z + lz];
  const pole = (lx: number, lz: number): void => {
    const [x, z] = at(lx, lz);
    m.log(p.palmWood, vary(0x6e5a43, r, 0.1), new Vector3(x, -0.1, z), new Vector3(x + (r() - 0.5) * 0.04, H + 0.15, z), 0.05, 6);
  };
  for (const [lx, lz] of [[-D / 2, -W / 2], [-D / 2, W / 2], [D / 2, -W / 2], [D / 2, W / 2]] as const) pole(lx, lz);
  // The walls: fronds stood side by side, tied to two rails.
  const wallAlong = (x0: number, z0: number, x1: number, z1: number): void => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const yaw = Math.atan2(x1 - x0, z1 - z0);
    for (let k = 0.06; k < len; k += 0.11) {
      const [x, z] = at(x0 + ((x1 - x0) * k) / len, z0 + ((z1 - z0) * k) / len);
      m.box(p.frond, vary(0xb49a6a, r, 0.14), x, 0.98 + r() * 0.05, z, 0.05, H - 0.12 + r() * 0.16, 0.13, yaw, { roll: (r() - 0.5) * 0.06 });
    }
    for (const y of [0.5, 1.55]) {
      const [ax, az] = at(x0, z0);
      const [bx, bz] = at(x1, z1);
      m.log(p.palmWood, 0x5e4c38, new Vector3(ax, y, az), new Vector3(bx, y, bz), 0.025, 5, { cast: false });
    }
  };
  wallAlong(-D / 2, -W / 2, -D / 2, W / 2);
  wallAlong(-D / 2, -W / 2, D / 2, -W / 2);
  wallAlong(-D / 2, W / 2, D / 2, W / 2);
  b.world.box('screen-back', s.x - D / 2, s.z, 0.16, W + 0.1, { y1: H });
  b.world.box('screen-north', s.x, s.z - W / 2, D + 0.1, 0.16, { y1: H });
  b.world.box('screen-south', s.x, s.z + W / 2, D + 0.1, 0.16, { y1: H });
  // Inside: a low bench of palm planks, a towel on a peg, sandals under the bench.
  {
    const [x, z] = at(-D / 2 + 0.25, 0);
    m.box(p.palmWood, 0x6e5a43, x, 0.4, z, 0.32, 0.05, 1.1);
    for (const dz of [-0.45, 0.45]) m.box(p.palmWood, 0x5e4c38, x, 0.2, z + dz, 0.28, 0.4, 0.05);
    m.box(p.cloth, 0x3f6f8f, x - 0.06, 1.35, z - 0.62, 0.03, 0.7, 0.36, 0, { cast: false });
    m.box(p.cloth, 0xc2272d, x - 0.06, 1.05, z - 0.62, 0.032, 0.06, 0.36, 0, { cast: false });
    m.box(p.goods, 0x2a221c, x + 0.15, 0.015, z + 0.2, 0.26, 0.03, 0.1, 0.1, { cast: false });
    m.box(p.goods, 0x2a221c, x + 0.15, 0.015, z + 0.34, 0.26, 0.03, 0.1, -0.1, { cast: false });
  }
  // A cloth hung over the open side's rail, half drawn.
  {
    const [x, z] = at(D / 2 + 0.02, -W / 4);
    m.box(p.cloth, 0x4a6fa5, x, 1.15, z, 0.02, 1.5, W / 2 - 0.05, 0, { cast: false });
    for (let i = 0; i < 4; i++) m.box(p.cloth, 0xe8e2d2, x + 0.012, 0.55 + i * 0.35, z, 0.012, 0.06, W / 2 - 0.05, 0, { cast: false });
  }

  const wardrobe = new Wardrobe(b.kit, b.own);
  const state = { dressed: null as Dressed | null, on: null as Person | null };
  const put = (who: Person): void => {
    if (state.dressed) return;
    state.dressed = wardrobe.dressNow(who, BATHING);
    state.on = who;
  };
  const off = (): void => {
    state.dressed?.remove();
    state.dressed = null;
    state.on = null;
  };
  const hotspot: Hotspot = {
    id: 'changing-screen',
    prompt: 'Change for the water',
    line: 'A screen of palm fronds by the pools.',
    at: new Vector3(s.x, 1.0, s.z),
    stand: { x: s.x - 0.1, z: s.z, yaw: -Math.PI / 2 },
    reach: 2.4,
    enabled: true,
    act: async (st) => {
      await st.time.wait(1.2);
      const who = me();
      if (!who) return;
      if (state.dressed) off(); else put(who);
      hotspot.prompt = state.dressed ? 'Change back into his clothes' : 'Change for the water';
    },
  };
  return {
    hotspot,
    get dressed() { return !!state.dressed; },
    update: (who, floating) => {
      if (floating && !state.dressed) put(who);
      else if (state.dressed && !floating && fromPools(who.position.x, who.position.z) > LEAVE && Math.hypot(who.position.x - s.x, who.position.z - s.z) > LEAVE) off();
      hotspot.prompt = state.dressed ? 'Change back into his clothes' : 'Change for the water';
    },
    reset: () => { off(); hotspot.prompt = 'Change for the water'; },
  };
}
