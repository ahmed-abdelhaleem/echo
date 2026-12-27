import { BoxGeometry, Group, Matrix4, PerspectiveCamera, Vector3, WebGLRenderTarget, type MeshStandardMaterial } from 'three';
import { keepOutOfCrowd } from '../places/town-life';
import type { Actor } from '../places/place';
import { grip, type HoldPose, type Item, type ItemSpec } from '../play/item';
import type { MomentBuilder, MomentStage } from '../play/moment';
import { phone } from '../world/models';
import { silence, someone } from './common';
import { before, Errand, flat, Gaze, giveWay, hideFar, Homes, part, pocket, prop, recall, solid, stillNow, walk } from './props-kit';

/** Kenji at the viewpoint up on the coast road, the whole town behind him to the north. */
const POSE = { x: 4, z: -143.6, yaw: Math.PI };
const START = { x: 6.2, z: -144.2, yaw: Math.PI * 0.8 };
const AWAY = { x: -46, z: -136 };
/** How each of them holds the phone. */
const SHOOT: HoldPose = { right: 0.02, up: 0.2, forward: 0.4, pitch: 0 };
const LOOK: HoldPose = { right: 0.03, up: 0.05, forward: 0.32, pitch: -0.5 };
const TAKE = grip([-0.012, 0.045, -0.009], [-0.2, 1, 0], [0, 0, 1], 'plate', [0, 0, -1]);
const W = 216;
const H = 440;

/** The phone with a working screen in the browser; a plain slab with the same grips where there is no page (tests). */
function handset(): ItemSpec & { screen?: MeshStandardMaterial } {
  if (typeof document !== 'undefined') return phone();
  const g = new Group();
  g.add(solid([part(new BoxGeometry(0.072, 0.15, 0.008), 0x222222, 0, 0, -0.004)]));
  return {
    id: 'phone', object: g,
    main: grip([0.03, -0.03, -0.031], [-0.55, 0.8, 0.12], [0.05, 0.0, 1], 'plate', [0.7, -0.35, 0.6]),
    inspect: LOOK, carry: LOOK,
  };
}

/**
 * A tourist wants a photo of himself with the town. Take the phone, frame it by
 * moving about, press: the picture is shown on the phone a moment before it goes back.
 */
export const photo: MomentBuilder = async (c) => {
  keepOutOfCrowd('visitor');
  const kenji = await someone(c, 'visitor', START);
  const spec = handset();
  const item = prop(c.place.scene, spec, START.x, -40, START.z);
  item.object.visible = false;
  const gaze = new Gaze();
  const away = new Errand(kenji);
  const camera = c.stage.camera.position;
  const me = c.place.actors[0];
  giveWay([kenji], me);
  const homes = new Homes(c.stage.camera);
  homes.add(kenji, START, () => { kenji.home(); kenji.person.object.visible = true; });
  let last: MomentStage | null = null;
  const v = new Vector3();
  const holds = (): boolean => me.hands.item === item;

  /** Put the phone in his hand where his hand already is, then lift it. */
  const inHand = async (who: Actor, it: Item): Promise<void> => {
    it.object.visible = true;
    who.person.object.updateMatrixWorld(true);
    const palm = who.person.right.palmWorld(new Matrix4());
    it.setWorld(palm.multiply(new Matrix4().copy(it.spec.main.matrix).invert()));
    it.captureRest();
    await who.hands.pickUp(it, LOOK);
  };

  /** What the phone saw, drawn onto its screen; how well Kenji sits in it. */
  const snap = (from: Actor): 'good' | 'close' | 'missed' => {
    const eye = from.person.headPosition(new Vector3()).add(new Vector3(Math.sin(from.person.yaw) * 0.35, -0.1, Math.cos(from.person.yaw) * 0.35));
    const look = eye.clone().add(new Vector3(Math.sin(from.person.yaw), -0.05, Math.cos(from.person.yaw)));
    const head = kenji.person.headPosition(new Vector3());
    const d = eye.distanceTo(head);
    const lens = new PerspectiveCamera(52, W / H, 0.1, 600);
    lens.position.copy(eye);
    lens.lookAt(look);
    lens.updateMatrixWorld(true);
    const ndc = head.clone().project(lens);
    const seen = Math.abs(ndc.x) < 0.8 && Math.abs(ndc.y) < 0.9 && ndc.z < 1;
    const r = c.stage.renderer as unknown as { setRenderTarget?: (t: unknown) => void } | undefined;
    if (r?.setRenderTarget && 'screen' in spec && spec.screen) {
      // One small picture, read back once: the post chain is skipped, so tone it here.
      const renderer = c.stage.renderer;
      const target = new WebGLRenderTarget(W, H);
      // Taken from behind the screen: their own arm and the phone are not in it.
      const body = from.person.object.visible;
      from.person.object.visible = false;
      item.object.visible = false;
      renderer.setRenderTarget(target);
      renderer.render(c.place.scene, lens);
      renderer.setRenderTarget(null);
      from.person.object.visible = body;
      item.object.visible = true;
      const px = new Uint8Array(W * H * 4);
      renderer.readRenderTargetPixels(target, 0, 0, W, H, px);
      target.dispose();
      const canvas = (spec.screen.emissiveMap!.image as HTMLCanvasElement);
      const g = canvas.getContext('2d')!;
      const img = g.createImageData(W, H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = ((H - 1 - y) * W + x) * 4;
        const o = (y * W + x) * 4;
        for (let k = 0; k < 3; k++) { const l = (px[i + k] / 255) * 1.6; img.data[o + k] = 255 * Math.pow(l / (1 + l), 1 / 2.2) * 1.25; }
        img.data[o + 3] = 255;
      }
      g.fillStyle = '#000';
      g.fillRect(0, 0, canvas.width, canvas.height);
      const tmp = document.createElement('canvas');
      tmp.width = W;
      tmp.height = H;
      tmp.getContext('2d')!.putImageData(img, 0, 0);
      g.drawImage(tmp, 0, 0, canvas.width, canvas.height);
      spec.screen.emissiveMap!.needsUpdate = true;
    }
    return !seen ? 'missed' : d < 2.2 ? 'close' : 'good';
  };

  return {
    id: 'photo', title: 'A photo at the viewpoint', notice: 'A man at the viewpoint holds his phone out to anyone who stops.',
    beats: ['afternoon'], at: new Vector3(START.x, 0, START.z), radius: 12, actors: [kenji],
    // His phone in the player's hand keeps him in the story until he has it back.
    get leave() { return holds() ? Infinity : 30; },
    endings: {
      good: { title: 'You took Kenji\'s photo', text: 'You stepped back until the town fit behind him and took his picture at the viewpoint.' },
      close: { title: 'You took Kenji\'s photo, up close', text: 'You took Kenji\'s picture from very near. He said his mother would like it.' },
      missed: { title: 'You photographed the view', text: 'You took Kenji\'s picture, mostly of the rooftops. He laughed and kept it.' },
      declined: { title: 'You said no to a photo', text: 'You told Kenji you were in a hurry. He took one of himself.' },
    },
    run: async (s) => {
      last = s;
      await homes.ready(s);
      const p = s.player;
      /** Into his pocket while the story's clock still runs, then on along the coast road. */
      const done = async <T,>(r: T): Promise<T> => {
        gaze.clear();
        kenji.person.stopActs(0.4);
        if (kenji.hands.item === item) await pocket(kenji, item);
        kenji.hands.reset();
        away.go(AWAY, 1.2);
        return r;
      };
      try {
        await inHand(kenji, item);
        // Somebody close, or lingering near by: he goes up to them to ask.
        let near = 0;
        await s.time.until(() => { near = s.distance(kenji.person.position) < 12 ? near + 1 / 30 : 0; return s.distance(kenji.person.position) < 5 || near > 3; }, 60);
        if (s.distance(kenji.person.position) > 12) return await done(null);
        if (s.distance(kenji.person.position) > 3) {
          const q = p.person.position;
          const k = kenji.person.position;
          const d = flat(q, k);
          await walk(kenji, { x: q.x + ((k.x - q.x) / d) * 1.8, z: q.z + ((k.z - q.z) / d) * 1.8 }, 1.2);
        }
        await s.time.until(() => s.quiet, 8);
        gaze.set(kenji, p);
        await s.say(kenji, 'Kenji', 'Excuse me, sorry. Would you take one of me? With the town behind?');
        const said = await s.offer([
          { id: 'yes', label: '"Sure. Show me which button."' },
          { id: 'no', label: '"Sorry, I\'m in a bit of a hurry."' },
        ], silence(s, kenji.person.position, 16, 8));
        if (said !== 'yes') {
          if (said === 'no') await s.say(kenji, 'Kenji', 'No, no, of course. Have a good day.');
          else kenji.person.shrug();
          gaze.set(kenji, null);
          // A selfie at arm's length instead.
          await walk(kenji, POSE, 1.2);
          await kenji.hands.moveTo({ right: 0.05, up: 0.25, forward: 0.55, pitch: 0.15, yaw: Math.PI }, { seconds: 0.8 });
          s.sound('camera', item.position(v));
          await s.time.wait(1.5);
          await kenji.hands.moveTo(LOOK, { seconds: 0.6 });
          await s.time.wait(1.2);
          return await done(said === 'no' ? 'declined' : null);
        }
        // He brings it over and shows the button, then takes his place.
        await walk(kenji, before(p, 0.8), 1.3);
        gaze.set(kenji, p);
        await kenji.hands.moveTo({ right: 0.08, up: -0.12, forward: 0.42, pitch: -0.3 }, { seconds: 0.6 });
        const handed = await s.borrow(async (loan) => {
          if (loan.left()) return false;
          await me.hands.receive(kenji.hands, 'R', TAKE, LOOK);
          s.carry(item);
          return true;
        });
        if (!handed) return await done(null);
        void s.say(kenji, 'Kenji', 'Just the big circle. I\'ll stand here, with the roofs behind.').catch(() => {});
        kenji.hands.reset();
        await walk(kenji, POSE, 1.2);
        gaze.set(kenji, p);
        kenji.person.play('m_idle_waiting_01', { loop: true, fade: 0.5 });
        // Framing is done by walking: the shot is taken from wherever they stand.
        let shot: 'good' | 'close' | 'missed' | null = null;
        let shooting = false;
        const press = s.prompt({
          id: 'shoot', prompt: 'Take the picture', at: () => p.person.position, reach: 0.8,
          run: async () => {
            if (shot || shooting) return;
            shooting = true;
            await s.borrow(async (loan) => {
              await me.hands.moveTo(SHOOT, { seconds: 0.6 });
              s.sound('camera', item.position(v));
              shot = snap(p);
              // The picture on the screen, close up for a moment.
              await me.hands.moveTo(LOOK, { seconds: 0.6 });
              const ph = item.position(new Vector3());
              const head = p.person.headPosition(new Vector3());
              // Over her shoulder, close to the screen, clear of her hair.
              const eye = head.sub(ph).setY(0).normalize().multiplyScalar(0.34).add(ph);
              eye.y = ph.y + 0.16;
              loan.view({ position: eye, target: ph, fov: 40 }, 0.8);
              await s.time.wait(2.6);
              loan.view(null);
            });
            shooting = false;
          },
        });
        // A picture, or, after a while or a walk away with it, he comes and asks for it back.
        let waited = 0;
        await s.time.until(() => {
          waited += 1 / 30;
          return shot !== null || !holds() || waited > 45 || flat(p.person.position, POSE) > 14;
        }, 120);
        await s.time.until(() => !shooting, 6);
        press();
        kenji.person.stopActs(0.4);
        if (!holds()) return await done(shot);
        // He comes for it and looks. Handed back as soon as the player is free to.
        if (shot === null) void s.say(kenji, 'Kenji', 'Shall I take that back? No picture is fine too.').catch(() => {});
        for (let i = 0; i < 8 && holds(); i++) {
          await walk(kenji, before(p, 0.8), 1.4);
          gaze.set(kenji, p);
          await s.borrow(async () => {
            await me.hands.moveTo({ right: 0.08, up: -0.12, forward: 0.42, pitch: -0.3 }, { seconds: 0.6 });
            await kenji.hands.receive(me.hands, 'R', item.spec.main, LOOK);
            s.carry(null);
          });
          if (holds()) await s.time.wait(1.5);
        }
        if (holds()) return await done(shot);
        if (shot) {
          gaze.set(kenji, item.object.position);
          await s.time.wait(1);
          await s.say(kenji, 'Kenji', shot === 'good' ? 'Oh, that\'s lovely. All the roofs. Thank you!'
            : shot === 'close' ? 'Ha! Very close. My mother will like my nose.' : 'Is that... the rooftops? Where am I? No, it\'s nice. Really.');
          kenji.person.nod();
          await s.time.wait(1.2);
        }
        return await done(shot);
      } finally {
        // Left behind part way: the clock has stopped, so the phone is simply put away.
        if (kenji.hands.item === item) { kenji.hands.reset(); item.object.visible = false; }
        if (!away.going) { gaze.clear(); stillNow(kenji); away.go(AWAY, 1.2); }
      }
    },
    update: () => { gaze.update(); away.update(); homes.update(); hideFar([kenji], camera); },
    reset: () => {
      away.stop();
      gaze.clear();
      if (last && holds()) last.carry(null);
      recall(item, [kenji.hands, me.hands]);
      item.object.visible = false;
      kenji.hands.reset();
      homes.later(kenji);
    },
  };
};

