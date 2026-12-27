import { BoxGeometry, CanvasTexture, CylinderGeometry, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, Vector3 } from 'three';
import { keepOutOfCrowd } from '../places/town-life';
import { groundAt, SPOTS } from '../places/town-plan';
import type { MomentBuilder, MomentStage } from '../play/moment';
import { HAND, SIGN } from '../places/street-props';
import { fromSeason, someone } from './common';
import { coloured, crowdGivesWay, Errand, hideFar, inHand, leave, lookAt, palmFrame, quiet, stroll } from './season-kit';

const ID = 'volunteers';
const BOARD_X = SPOTS.noticeBoard.x - 1.25 + 0.04;
const FLOOR = groundAt(SPOTS.noticeBoard.x, SPOTS.noticeBoard.z);
/** The sheet goes on the cork's north end, over older notices. */
const SHEET = new Vector3(BOARD_X + 0.012, FLOOR + 1.43, SPOTS.noticeBoard.z + 0.42);
const PIN = new Vector3(BOARD_X + 0.02, FLOOR + 1.6, SHEET.z - 0.15);
const STRING = 0.26;
const NAMES = ['Aylin Demir', 'Berk A.', 'R. Okafor', 'Tom + Bea', 'Malik', 'Joanna P.'];
/** Line `i` of the sheet, from the top, in canvas pixels; the sheet is 256 x 360. */
const lineY = (i: number): number => 150 + i * 26;

/** Vignette 13: a sign-up sheet for a Saturday of tree planting. Six names on it so far. */
export const volunteers: MomentBuilder = async (c) => {
  keepOutOfCrowd('volunteer');
  const START = { x: BOARD_X + 3.1, z: SHEET.z + 1.9, yaw: -Math.PI / 2 - 0.4 };
  const aylin = await someone(c, 'volunteer', START);
  crowdGivesWay([aylin]);
  const canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
  const texture = canvas ? new CanvasTexture(canvas) : null;
  if (canvas && texture) { canvas.width = 256; canvas.height = 360; texture.colorSpace = SRGBColorSpace; texture.anisotropy = 4; }
  const draw = (written: number): void => {
    const g = canvas?.getContext('2d');
    if (!g || !texture) return;
    g.fillStyle = '#fbfaf4';
    g.fillRect(0, 0, 256, 360);
    g.fillStyle = '#2d5a3a';
    g.textAlign = 'center';
    g.font = `700 26px ${SIGN}`;
    g.fillText('VOLUNTEER DAY', 128, 40);
    g.font = `400 18px ${SIGN}`;
    g.fillText('Planting trees at Hollow Park', 128, 70);
    g.fillText('Saturday 14th, 9 am. Gloves provided', 128, 94);
    g.textAlign = 'left';
    for (let i = 0; i < 9; i++) {
      g.strokeStyle = '#b8c0c8';
      g.beginPath(); g.moveTo(22, lineY(i) + 6); g.lineTo(234, lineY(i) + 6); g.stroke();
      g.fillStyle = '#9aa';
      g.font = `400 13px ${SIGN}`;
      g.fillText(`${i + 1}.`, 4, lineY(i));
    }
    g.font = `400 20px ${HAND}`;
    NAMES.forEach((n, i) => { g.fillStyle = ['#223', '#1a3a7a', '#222', '#4a2a6a', '#1a3a7a', '#222'][i]; g.fillText(n, 28 + (i % 3) * 6, lineY(i)); });
    if (written > 0) {
      g.save();
      g.beginPath(); g.rect(24, lineY(6) - 22, 120 * written, 32); g.clip();
      g.fillStyle = '#1a3a7a';
      g.font = `400 22px ${HAND}`;
      g.fillText('Noor', 30, lineY(6));
      g.restore();
    }
    texture.needsUpdate = true;
  };
  // Lit like the other notices on the board.
  const sheet = new Mesh(new PlaneGeometry(0.21, 0.295), new MeshStandardMaterial({ color: texture ? 0xffffff : 0xfbfaf4, map: texture, emissiveMap: texture, emissive: texture ? 0xffffff : 0, emissiveIntensity: 0.1, roughness: 0.55, envMapIntensity: 0.4 }));
  sheet.castShadow = false;
  c.place.scene.add(sheet);
  /** On the board: facing east, toward whoever reads it. */
  const onBoard = new Matrix4().makeRotationY(Math.PI / 2).setPosition(SHEET);
  const pen = coloured([[new CylinderGeometry(0.0055, 0.0045, 0.13, 8), 0x2a4ea0], [new CylinderGeometry(0.006, 0.006, 0.03, 8), 0xe8e8e8, new Matrix4().makeTranslation(0, 0.05, 0)]], false);
  const string = coloured([[new BoxGeometry(0.002, 1, 0.002), 0xe8e2d0, new Matrix4().makeTranslation(0, -0.5, 0)]], false);
  string.position.copy(PIN);
  c.place.scene.add(pen, string);
  const penRest = new Matrix4().setPosition(PIN.x + 0.006, PIN.y - STRING - 0.065, PIN.z);
  const top = new Vector3();
  const tip = new Vector3();
  let stage: MomentStage | null = null;
  let signed = false;
  let errand: Errand | null = null;
  const seen = [aylin, sheet, pen, string];

  const home = (): void => {
    const me = stage?.player;
    if (me && pen.parent !== c.place.scene) me.hands.reset();
    aylin.home();
    aylin.person.play('f_idle_waiting_01', { loop: true, fade: 0.01 });
    // She holds the sheet against a folder, ready to pin it up.
    leave(sheet, c.place.scene);
    inHand(sheet, aylin.person, 'R', new Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, 0.13, 0.01));
    leave(pen, c.place.scene, penRest);
    signed = false;
    errand = null;
    draw(0);
    stage = null;
  };
  home();

  /** She pins it at eye height, presses it flat, steps back. */
  const pin = async (s: MomentStage): Promise<void> => {
    await stroll(s, aylin, BOARD_X + 0.62, SHEET.z, -Math.PI / 2);
    aylin.person.stopActs(0.3);
    const target = palmFrame(new Vector3(SHEET.x + 0.02, SHEET.y, SHEET.z), new Vector3(0, 1, 0), new Vector3(-1, 0, 0), new Matrix4());
    await aylin.hands.reach('R', () => target, new Vector3(1, 0, 0), 'open', { seconds: 1.1 });
    leave(sheet, c.place.scene, onBoard);
    s.sound('paper', SHEET);
    await s.time.wait(0.3);
    await aylin.hands.letGo('R', new Vector3(1, 0, 0));
    errand = new Errand(aylin, [{ x: BOARD_X + 2.3, z: SHEET.z + 2.2, yaw: -2.2 }], 1, () => stage?.player ?? null);
  };

  /** Noor takes the pen on its string and writes her name on line seven. */
  const write = async (s: MomentStage): Promise<boolean> => {
    const r = await s.borrow(async (loan) => {
      const me = s.player;
      if (!(await loan.walkTo({ x: BOARD_X + 0.48, z: SHEET.z - 0.12, yaw: -Math.PI / 2 }, SHEET))) return false;
      // Eyes on the sheet while the pen is in her hand.
      s.gaze(SHEET);
      const take = (): Matrix4 => palmFrame(pen.getWorldPosition(new Vector3()).add(new Vector3(0.02, 0, 0)), new Vector3(0, 0, 1), new Vector3(-1, 0, 0), new Matrix4());
      await me.hands.reach('R', take, new Vector3(1, 0, -0.3), 'wrap', { seconds: 0.9 });
      pen.updateMatrixWorld(true);
      const local = new Matrix4().copy(me.person.right.palmWorld(new Matrix4())).invert().multiply(pen.matrixWorld);
      inHand(pen, me.person, 'R', local);
      // Tip into the paper: the palm goes wherever puts the tip on the line.
      const turn = palmFrame(new Vector3(), new Vector3(0, 0.3, 1), new Vector3(-0.36, 0.9, -0.27), new Matrix4());
      const tipInPalm = new Vector3(0, -0.065, 0).applyMatrix4(local);
      const palmFor = (p: Vector3, out: Matrix4): Matrix4 => out.copy(turn).setPosition(p.clone().sub(tipInPalm.clone().applyMatrix4(new Matrix4().extractRotation(turn))));
      const line = (k: number, out: Vector3): Vector3 => out.set(SHEET.x + 0.004, SHEET.y + 0.1475 - (lineY(6) / 360) * 0.295 + 0.004 * Math.sin(k * 40), SHEET.z + 0.105 - 0.03 - k * 0.1);
      const start = palmFor(line(0, tip), new Matrix4());
      await me.hands.reach('R', () => start, new Vector3(1, 0, 0), 'wrap', { seconds: 0.9 });
      const arm = me.person.arms.R;
      const m = new Matrix4();
      s.sound('paper', SHEET);
      await s.time.run(2.2, (k) => { palmFor(line(k, tip), m); arm.palm.copy(m); arm.weight = 1; draw(k); });
      draw(1);
      signed = true;
      // The pen back on its string.
      await me.hands.reach('R', () => new Matrix4().multiplyMatrices(penRest, local.clone().invert()), new Vector3(1, 0, 0), 'wrap', { seconds: 0.9 });
      leave(pen, c.place.scene, penRest);
      await me.hands.letGo('R', new Vector3(1, 0, -0.2));
      s.gaze(null);
      return true;
    });
    return r === true;
  };

  return {
    id: ID, title: 'The sign-up sheet', notice: 'A volunteer by the notice board, with a sheet for a day of planting trees.',
    beats: ['evening'], at: new Vector3(SPOTS.noticeBoard.x, 0, SPOTS.noticeBoard.z), radius: 12, leave: 80, actors: [aylin],
    endings: {
      signed: fromSeason(13, 1, 'You signed up', "Your name is the seventh. You'll probably not regret this."),
      later: fromSeason(13, 2, 'You walked on', 'The sheet will be there until Friday.'),
      mine: fromSeason(13, 3, 'You kept your Saturday', 'You feel fine about this.'),
    },
    run: async (s) => {
      stage = s;
      const board = new Vector3(SHEET.x, 0, SHEET.z);
      await pin(s);
      await s.time.until(() => s.distance(board) < 3.2, 60);
      if (s.distance(board) >= 3.2) return null;
      quiet(s.think("A Saturday of planting trees. Six names. You don't particularly want to go. Or not."));
      lookAt(aylin.person, s.player.person.headPosition(new Vector3()));
      quiet(s.say(aylin, 'Aylin', 'Saturday the fourteenth, if you fancy it. We bring the trees, you bring you.'));
      let writing = false;
      const off = s.prompt({ id: 'write', prompt: 'Write your name on the sheet', at: SHEET, reach: 1.5, run: async () => { if (writing || signed) return; writing = true; try { await write(s); } finally { writing = false; } } });
      const said = await s.offer([{ id: 'mine', label: '"Not this time. My Saturdays are for me."' }], () => signed || writing || s.distance(board) > 7);
      await s.time.until(() => !writing, 20);
      s.gaze(null);
      off();
      lookAt(aylin.person, s.player.person.headPosition(new Vector3()));
      if (signed) {
        aylin.person.nod();
        await s.say(aylin, 'Aylin', 'Seven! Thank you. Wear old shoes, it gets muddy.');
        lookAt(aylin.person, null);
        return 'signed';
      }
      if (said === 'mine') {
        await s.say(s.player, 'Noor', 'Not this time. My Saturdays are for me.');
        aylin.person.nod();
        await s.say(aylin, 'Aylin', 'Fair. Saturdays are precious. Have a good evening!');
        lookAt(aylin.person, null);
        return 'mine';
      }
      lookAt(aylin.person, null);
      return 'later';
    },
    update: (dt) => {
      errand?.update(dt);
      // The string runs from its pin to the top of the pen, wherever the pen is.
      top.set(0, 0.065, 0).applyMatrix4(pen.matrixWorld);
      string.scale.set(1, Math.max(top.distanceTo(PIN), 0.01), 1);
      string.lookAt(top);
      string.rotateX(-Math.PI / 2);
      hideFar(c.stage.camera.position, seen);
    },
    reset: home,
  };
};
