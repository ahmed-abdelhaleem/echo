import { BoxGeometry, CylinderGeometry, Matrix4, Mesh, Object3D, Vector3 } from 'three';
import { SPOTS } from '../places/town-plan';
import { keepOutOfCrowd } from '../places/town-life';
import type { MomentBuilder, MomentStage } from '../play/moment';
import { comes, fromSeason, point, someone } from './common';
import { Arm, coloured, hideFar, inHand, leave, lookAt, placed, quiet, setWorld, type ArmGoal } from './season-kit';

const B = SPOTS.busker;
/** He faces north, into the square, with the sea behind him. */
const YAW = Math.PI;
const SONG = 36;
const PAUSE = 6;

/** Guitar space: +X up the neck, +Z out of the top, origin in the middle of the body. */
function guitar(): Mesh {
  const turn = new Matrix4().makeRotationX(Math.PI / 2);
  const t = (x: number, y: number, z: number): Matrix4 => new Matrix4().makeTranslation(x, y, z).multiply(turn);
  return coloured([
    [new CylinderGeometry(0.19, 0.19, 0.095, 24), 0xb07a3c, t(-0.07, 0, 0)],
    [new CylinderGeometry(0.145, 0.145, 0.095, 24), 0xb07a3c, t(0.14, 0, 0)],
    [new CylinderGeometry(0.046, 0.046, 0.1, 18), 0x1a1210, t(0.08, 0, 0.002)],
    [new BoxGeometry(0.035, 0.11, 0.012), 0x2a1c14, new Matrix4().makeTranslation(-0.15, 0, 0.052)],
    [new BoxGeometry(0.46, 0.052, 0.026), 0x3a2618, new Matrix4().makeTranslation(0.48, 0, 0.03)],
    [new BoxGeometry(0.6, 0.03, 0.004), 0xd8d4cc, new Matrix4().makeTranslation(0.17, 0, 0.05)],
    [new BoxGeometry(0.17, 0.075, 0.022), 0x2a1c14, new Matrix4().makeTranslation(0.78, 0, 0.026)],
  ]);
}

/** An open case on the ground, lid up behind, a few coins on the lining. Case space: +Z toward the listeners. */
function caseWithCoins(): Mesh {
  const lid = new Matrix4().makeTranslation(0, 0.17, -0.175).multiply(new Matrix4().makeRotationX(-0.25));
  const parts: [BoxGeometry | CylinderGeometry, number, Matrix4?][] = [
    [new BoxGeometry(0.98, 0.09, 0.36), 0x1c1a1c, new Matrix4().makeTranslation(0, 0.045, 0)],
    [new BoxGeometry(0.92, 0.01, 0.3), 0x7a1e2a, new Matrix4().makeTranslation(0, 0.088, 0)],
    [new BoxGeometry(0.98, 0.34, 0.02), 0x1c1a1c, lid],
  ];
  for (const [x, z] of [[-0.2, 0.05], [-0.16, -0.06], [0.12, 0.08], [0.25, -0.03], [0.02, 0.1]]) parts.push([new CylinderGeometry(0.012, 0.012, 0.003, 10), x > 0 ? 0xc9a648 : 0xb8b8b4, new Matrix4().makeTranslation(x, 0.095, z)]);
  return coloured(parts);
}

/** Palm goals for playing: fingers of the left hand round the neck, the right hand over the strings. */
const NECK: ArmGoal = { at: [-0.38, 1.25, 0.2], fingers: [0.05, 0.55, 0.85], palm: [0.55, -0.25, 0.4], pose: 'wrap' };
const STRUM: ArmGoal = { at: [0.03, 1.02, 0.31], fingers: [-0.45, -0.85, 0.1], palm: [0, 0.1, -1], pose: 'plate' };
const POCKET: ArmGoal = { at: [0.19, 0.93, 0.03], fingers: [0, -1, 0.1], palm: [-1, 0, 0], pose: 'plate' };

/** Vignette 15: a busker who is genuinely good. Listening, paying and passing by are all fine. */
export const busker: MomentBuilder = async (c) => {
  keepOutOfCrowd('busker', 'owner');
  const at = point(B);
  const ear = point(B, 1.2);
  const elio = await someone(c, 'busker', { ...B, yaw: YAW });
  // An older man who stopped on his way to the stalls and has not left yet: in the open,
  // clear of the bin by the stall, turned to the guitar.
  const listener = await someone(c, 'owner', { x: B.x + 1.9, z: B.z - 3.8, yaw: -0.46 });
  const instrument = guitar();
  // Worn on a strap: the guitar moves with him, the hands find it.
  const strap = new Object3D();
  strap.add(instrument);
  elio.person.object.add(strap);
  {
    const neck = new Vector3(0.85, 0.5, 0.08).normalize();
    const face = new Vector3(0, 0.12, 1).normalize();
    const side = new Vector3().crossVectors(face, neck).normalize();
    face.crossVectors(neck, side);
    // In his own frame +X is his left: the neck goes that way, a little up.
    strap.matrix.makeBasis(neck, side, face).setPosition(-0.03, 1.01, 0.2);
    strap.matrix.decompose(strap.position, strap.quaternion, strap.scale);
  }
  const box = caseWithCoins();
  const caseAt = new Vector3(B.x, 0, B.z - 1.05);
  box.position.set(caseAt.x, c.place.actors[0].person.ground(caseAt.x, caseAt.z), caseAt.z);
  box.rotation.y = YAW;
  c.place.scene.add(box);
  const caseTop = box.position.clone().setY(box.position.y + 0.1);
  // Nobody walks through the case while it is out; it is only out this stretch of the day.
  const blocker = c.place.world.box('busker case', caseAt.x, caseAt.z, 1.0, 0.38, { y1: 0.3 });
  blocker.enabled = false;
  const coin = coloured([[new CylinderGeometry(0.012, 0.012, 0.003, 10), 0xd0ac4c]]);
  coin.visible = false;
  c.place.scene.add(coin);

  const left = new Arm(elio.person, 'L');
  const right = new Arm(elio.person, 'R');
  let hand: Arm | null = null;
  let clock = 0;
  let playing = false;
  let gave = false;
  let giving = false;

  const startPlaying = (): void => {
    left.go(NECK, 0.01);
    right.go(STRUM, 0.01);
    elio.person.play('m_idle_neutral_02', { loop: true, fade: 0.5 });
    listener.person.play('m_gestic_listen_neutral_01', { loop: true, fade: 0.5 });
  };

  const home = (): void => {
    elio.home();
    listener.home();
    left.clear();
    right.clear();
    hand?.clear();
    hand = null;
    if (coin.parent !== c.place.scene) leave(coin, c.place.scene);
    coin.visible = false;
    box.visible = false;
    blocker.enabled = false;
    gave = giving = false;
    clock = 0;
    playing = false;
  };

  /** Noor takes a coin from her pocket and lets it fall into the case. */
  const giveCoin = async (s: MomentStage): Promise<void> => {
    giving = true;
    try {
      await s.borrow(async (loan) => {
        const me = s.player.person;
        if (!(await loan.walkTo({ x: caseAt.x - 0.1, z: caseAt.z - 0.47, yaw: 0 }, caseAt))) return;
        const side = s.player.hands.holding ? 'L' : 'R';
        const flip = side === 'L' ? -1 : 1;
        const arm = hand = new Arm(me, side);
        await s.time.wait(arm.go({ ...POCKET, at: [POCKET.at[0] * flip, POCKET.at[1], POCKET.at[2]], palm: [-flip, 0, 0] }, 0.7) + 0.15);
        inHand(coin, me, side, new Matrix4().makeTranslation(0, 0.045, 0.012));
        coin.visible = true;
        s.sound('take-coin', coin.getWorldPosition(new Vector3()));
        s.gaze(caseTop);
        // Over the case at the hip, the arm almost straight: no need to bow for a coin.
        await s.time.wait(arm.go({ at: [0.1 * flip, 0.9, 0.34], fingers: [0, -0.6, 1], palm: [0, -1, 0.2], pose: 'relaxed' }, 0.9) + 0.1);
        leave(coin, c.place.scene);
        const from = coin.position.clone();
        const floor = box.position.y + 0.096;
        const land = new Vector3(caseAt.x + (from.x - caseAt.x) * 0.5 + 0.05, floor, caseAt.z + (from.z - caseAt.z) * 0.4);
        s.gaze(() => coin.position);
        await s.time.run(0.36, (k) => {
          coin.position.lerpVectors(from, land, k);
          coin.position.y = from.y + (floor - from.y) * k * k;
          coin.rotation.x = k * 6;
        });
        setWorld(coin, placed(land.x, floor, land.z, 0.4));
        s.sound('put-coin', land);
        gave = true;
        elio.person.nod();
        lookAt(elio.person, me.headPosition(new Vector3()));
        arm.free();
        s.gaze(null);
        await s.time.wait(0.5);
      });
    } finally {
      giving = false;
    }
  };

  const seen = [elio, listener, box];
  return {
    id: 'busker', title: 'The busker', notice: 'Somebody is playing guitar on the square, and he is good. An open case lies at his feet.',
    beats: ['afternoon'], at, radius: 14, leave: 80, actors: [elio, listener],
    endings: {
      stayed: fromSeason(15, 1, 'You stopped to listen', 'He plays two more songs. You stay for both.'),
      paid: fromSeason(15, 2, 'You left some money', 'A good exchange. Brief and real.'),
      passed: fromSeason(15, 3, 'You kept your pace', 'You hear the music fade as you walk. There will be other buskers.'),
    },
    run: async (s) => {
      if (!(await comes(s, at, 9, 60))) return null;
      quiet(s.think('He is good. Not showing-off good, just genuinely good.'));
      // A look at him, then down at the open case, then the eyes are hers again.
      const head = new Vector3();
      quiet((async () => {
        s.gaze(() => elio.person.headPosition(head));
        await s.time.wait(3.2);
        if (!giving) s.gaze(caseTop);
        await s.time.wait(1.6);
        if (!giving) s.gaze(null);
      })());
      const off = s.prompt({ id: 'coin', prompt: 'Leave a coin in the case', at: () => caseAt, reach: 2.2, run: async () => { if (gave || giving) return; await giveCoin(s); if (gave) off(); } });
      let stayed = 0;
      let thanked = false;
      for (;;) {
        await s.time.wait(0.1);
        if (giving) continue;
        const d = s.distance(at);
        if (d < 10 && !s.car) stayed += 0.1;
        if (stayed > 30 && !thanked && d < 7 && clock % (SONG + PAUSE) > SONG + 1) {
          thanked = true;
          lookAt(elio.person, s.player.person.headPosition(new Vector3()));
          await s.say(elio, 'Elio', 'Thanks for staying. This next one is short.');
          lookAt(elio.person, null);
        }
        if (stayed > 80) return 'stayed';
        if (d > 15) return stayed > 30 ? 'stayed' : gave ? 'paid' : 'passed';
      }
    },
    music: () => (playing ? ear : null),
    update: (dt) => {
      clock += dt;
      const t = clock % (SONG + PAUSE);
      const now = t < SONG;
      if (now !== playing) {
        playing = now;
        // Between songs he looks up; the listener claps.
        if (!now) { listener.person.play('m_claphands_01', { fade: 0.3 }); elio.person.nod(); } else listener.person.play('m_gestic_listen_neutral_01', { loop: true, fade: 0.6 });
      }
      if (!left.on) startPlaying();
      // A steady strum, a little accent on the first of four.
      const beat = (clock * 2.1) % 1;
      right.wobble[1] = playing ? 0.045 * Math.cos(beat * Math.PI * 2) * (beat < 0.25 ? 1.2 : 1) : 0;
      left.wobble[0] = playing ? -0.03 * Math.round(Math.sin(clock * 0.35) * 2) * 0.5 : 0;
      left.update(dt);
      right.update(dt);
      hand?.update(dt);
      if (hand && !hand.on) hand = null;
      blocker.enabled = true;
      hideFar(c.stage.camera.position, seen);
    },
    reset: home,
  };
};
