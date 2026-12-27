import { CylinderGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, SphereGeometry, Vector3 } from 'three';
import { STALLS } from '../places/town-market';
import { groundAt } from '../places/town-plan';
import { grip, Item } from '../play/item';
import type { Loan, Moment, MomentStage } from '../play/moment';
import type { StoryContext } from './common';

/** The apple stall: first in the row, counter front at z 36.6, top at 0.91 m. */
const STALL = { x: STALLS[0], z: 36.6 };
const TOP = groundAt(STALL.x, STALL.z) + 0.915;
const MOUTH = { right: 0.02, up: 0.33, forward: 0.13, pitch: 0.2 };
const HOLD = { right: 0.2, up: -0.2, forward: 0.26, pitch: 0 };

/** What Noor has in her pockets from the stall: an apple kept for later, a core in a tissue. */
export const pocket = { apple: false, core: false };

/** An apple from the stall: choose one, pay, and eat it walking on, or keep it for later. */
export function fruit(c: StoryContext): Moment {
  const apple = new Group();
  const skin = new Mesh(new SphereGeometry(0.038, 14, 10), new MeshStandardMaterial({ color: 0xb8322a, roughness: 0.45 }));
  skin.scale.set(1, 0.9, 1);
  skin.castShadow = true;
  const stem = new Mesh(new CylinderGeometry(0.002, 0.003, 0.022, 5), new MeshStandardMaterial({ color: 0x4a3420 }));
  stem.position.y = 0.04;
  apple.add(skin, stem);
  apple.name = 'do-apple';
  const rest = new Matrix4().makeTranslation(STALL.x + 0.3, TOP + 0.034, STALL.z + 0.03);
  apple.applyMatrix4(rest);
  c.place.scene.add(apple);
  const item = new Item({
    id: 'apple', object: apple, hand: 'R', liftHeight: 0.04,
    shape: { kind: 'cylinder', radius: 0.038, y0: -0.034, y1: 0.034 },
    main: grip([0, 0.01, -0.044], [0, 1, 0.2], [0, 0, 1], 'mug', [0, 0.3, -1]),
    inspect: { right: 0.06, up: 0.05, forward: 0.3, pitch: 0.1 },
    carry: HOLD,
  });
  const at = new Vector3(STALL.x, TOP, STALL.z);
  const spot = new Vector3();
  let eating = false;
  let bites = 0;
  let away = 0;

  const restock = (): void => {
    apple.visible = true;
    skin.scale.set(1, 0.9, 1);
    item.setWorld(rest);
    item.captureRest();
  };

  async function buy(s: MomentStage, loan: Loan): Promise<string> {
    const p = s.player;
    if (!(await loan.walkTo({ x: STALL.x + 0.12, z: STALL.z - 0.42, yaw: 0.15 }, item.position(new Vector3())))) return '';
    if (loan.left()) return '';
    // Choosing one by hand: it comes up to be looked at, then the coin goes down on the counter.
    await p.hands.pickUp(item);
    if (p.hands.item !== item) return '';
    await s.time.wait(0.5);
    s.sound('coin', at);
    const k = await loan.keys([{ key: 'E', label: 'Eat it on the way' }, { key: 'F', label: 'Keep it for later' }], 20);
    if (k === 'F') {
      // Into the coat pocket: the hand takes it down to the hip and comes back empty.
      await p.hands.moveTo({ right: 0.2, up: -0.4, forward: 0.06, pitch: 0 }, { seconds: 0.6 });
      apple.visible = false;
      p.hands.release();
      pocket.apple = true;
      return 'kept';
    }
    if (k === '') { await p.hands.putDown(); return ''; }
    await p.hands.moveTo(HOLD, { seconds: 0.6 });
    return 'eat';
  }

  /** Bites now and then while she walks; the core goes into a tissue in her pocket. */
  async function eat(s: MomentStage): Promise<void> {
    const h = s.player.hands;
    eating = true;
    bites = 0;
    try {
      while (bites < 4 && h.item === item) {
        await s.time.wait(bites === 0 ? 1.2 : 3.5);
        if (h.item !== item) break;
        await h.moveTo(MOUTH, { seconds: 0.55 });
        s.sound('tap', s.player.person.head.getWorldPosition(new Vector3()));
        bites++;
        skin.scale.set(1 - bites * 0.17, 0.9 - bites * 0.1, 1 - bites * 0.12);
        await s.time.wait(0.35);
        if (h.item !== item) break;
        await h.moveTo(HOLD, { seconds: 0.6 });
      }
    } finally {
      eating = false;
      if (h.item === item) { apple.visible = false; h.release(); }
      if (bites >= 4) pocket.core = true;
    }
  }

  return {
    id: 'do-fruit', title: 'Apples', notice: 'A stall piled with apples, a tin for the money.', beats: ['afternoon'],
    at, radius: 4, repeat: true, actors: [], endings: {},
    // While she eats walking on, the moment goes with her.
    get leave() { return eating ? Infinity : 10; },
    update: (dt) => {
      // A new apple at the front once one has gone, when nobody is looking closely.
      if (!apple.visible && !eating) { away += dt; if (away > 25) { away = 0; restock(); } }
    },
    run: async (s) => {
      if (!apple.visible || eating) return null;
      let go = false;
      const off = s.prompt({ id: 'apple', prompt: 'Choose an apple', at: () => item.position(spot), reach: 1.8, run: () => { go = true; } });
      await s.time.until(() => go || s.distance(at) > 6, 1e9);
      off();
      if (!go) return null;
      const r = await s.borrow((loan) => buy(s, loan));
      if (r === 'eat') await eat(s);
      return null;
    },
    reset: () => { eating = false; away = 0; restock(); },
  };
}
