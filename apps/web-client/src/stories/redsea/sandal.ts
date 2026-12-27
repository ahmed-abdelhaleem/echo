import { Matrix4, Vector3 } from 'three';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import { quiet } from '../shared/kit';
import { groundOf, passedBy, pickUpWith, prop, recall, release, sandal, shared, stow } from './kit';
import { SPOTS } from './spots';
import { SANDAL as T } from './words';

/**
 * Design 1.3, `sea-sandal`. A child's pink sandal half in the sand by a shade post. Picking it up
 * is a crouch with a reason. Then two places take it: the post's nail where it was lost, or the
 * lifeguard's chair. Carried off the beach, it goes into her bag; seen and left, that is told too.
 */
export const smallSandal: MomentBuilder = async (c) => {
  const sh = shared(c);
  const ground = groundOf(c);
  const me = c.place.actors[0];
  // Half in the sand: tipped up on one edge, its heel under.
  const yIn = ground(SPOTS.sandal.x, SPOTS.sandal.z) + 0.003;
  const shoe = prop(c.place.scene, sandal(sh.props), SPOTS.sandal.x, yIn, SPOTS.sandal.z, SPOTS.sandal.yaw);
  shoe.object.rotation.set(0.12, SPOTS.sandal.yaw, 0.08);
  shoe.object.updateMatrixWorld(true);
  shoe.captureRest();
  shoe.home.copy(shoe.rest);
  // The shade post and its nail, and the lifeguard's chair, are the place's (places/redsea/beach.ts):
  // the nail sticks out of the post's west face 1.3 m up; the chair stands 1.4 m square.
  const nailY = ground(SPOTS.post.x, SPOTS.post.z) + 1.31;
  const nailAt = new Vector3(SPOTS.post.x - 0.2, nailY, SPOTS.post.z);
  // Hung by its strap, sole against the post, toes down.
  const onNail = new Matrix4().makeRotationY(Math.PI / 2).multiply(new Matrix4().makeRotationX(Math.PI / 2)).setPosition(SPOTS.post.x - 0.13, nailY - 0.1, SPOTS.post.z);
  // Hung by its strap over the third rung of the chair's ladder, at hand height, on the sea side
  // (places/redsea/beach.ts: rungs 0.4 m apart from 0.4 m up, their east face 0.6 m out from the middle).
  const RUNG = { x: SPOTS.chair.x + 0.6, y: ground(SPOTS.chair.x, SPOTS.chair.z) + 1.2, z: SPOTS.chair.z };
  const chairAt = new Vector3(RUNG.x + 0.03, RUNG.y - 0.1, RUNG.z);
  const onChair = new Matrix4().makeRotationY(-Math.PI / 2).multiply(new Matrix4().makeRotationX(Math.PI / 2)).setPosition(chairAt.x, chairAt.y, chairAt.z);
  const where = new Vector3(SPOTS.sandal.x, 0, SPOTS.sandal.z);
  let left: 'nail' | 'chair' | 'bag' | null = null;
  let last: MomentStage | null = null;

  const story = async (s: MomentStage): Promise<string> => {
    const p = s.player;
    const passed = passedBy(s, () => where, 8, 13);
    let picked = false;
    let inHand = false;
    const off = s.prompt({
      id: 'pick', prompt: T.pick, at: () => shoe.position(new Vector3()), reach: 2.0,
      run: async () => { if (!picked) { picked = true; inHand = (await s.borrow((loan) => pickUpWith(s, loan, shoe))) === true; picked = inHand; } },
    });
    // A thing the size of a hand, half in the sand: a quiet marker over it until it is picked up, or nobody finds it.
    const lost = new Vector3();
    s.mark(() => shoe.position(lost).setY(lost.y + 0.35));
    // Held only once the fingers have closed on it, not while the hand is still on its way.
    await s.time.until(() => (inHand && p.hands.item === shoe) || (!picked && passed()), 1e9);
    off();
    s.mark(null);
    if (p.hands.item !== shoe) return 'saw';
    quiet(s.think(T.thought));
    // Two places take it; walking off the beach with it puts it in her bag.
    let to: 'nail' | 'chair' | null = null;
    const offNail = s.prompt({ id: 'hang', prompt: T.hang, at: nailAt, reach: 2.2, run: () => { to = 'nail'; } });
    const offChair = s.prompt({ id: 'chair', prompt: T.chair, at: chairAt, reach: 3.4, run: () => { to = 'chair'; } });
    const away = (): boolean => s.distance(where) > 34;
    for (;;) {
      await s.time.until(() => to !== null || away() || p.hands.item !== shoe, 1e9);
      if (p.hands.item !== shoe) { offNail(); offChair(); return 'saw'; }
      if (away()) {
        offNail(); offChair();
        await stow(p, shoe);
        s.carry(null);
        left = 'bag';
        return 'carried';
      }
      const target = to === 'nail' ? onNail : onChair;
      const done = await s.borrow(async (loan) => {
        const at = new Vector3().setFromMatrixPosition(target);
        // The nail is on the post's west face (she faces east), the ladder on the chair's east side (she faces west).
        const yaw = to === 'nail' ? Math.PI / 2 : -Math.PI / 2;
        if (!(await loan.walkTo({ x: at.x - Math.sin(yaw) * 0.55, z: at.z - Math.cos(yaw) * 0.55, yaw }, at))) return false;
        await p.hands.putDown(target.clone());
        return p.hands.item !== shoe;
      });
      if (done) {
        s.carry(null);
        left = to;
        offNail(); offChair();
        return to === 'nail' ? 'hung' : 'chair';
      }
      to = null;
    }
  };

  return {
    id: 'sea-sandal', title: T.title, notice: T.notice, beats: ['sea-afternoon', 'sea-night'],
    at: where, radius: 9,
    get leave() { return me.hands.item === shoe ? Infinity : 50; },
    actors: [], endings: T.endings,
    run: async (s) => { last = s; return story(s); },
    reset: () => {
      if (last && me.hands.item === shoe) last.carry(null);
      // Where she left it, it stays; otherwise back in the sand.
      if (left === 'nail') { recall(shoe, [me.hands]); shoe.setWorld(onNail); shoe.captureRest(); shoe.object.visible = true; }
      else if (left === 'chair') { recall(shoe, [me.hands]); shoe.setWorld(onChair); shoe.captureRest(); shoe.object.visible = true; }
      else { recall(shoe, [me.hands]); shoe.object.visible = left !== 'bag'; }
    },
    dispose: () => release(c),
  };
};
