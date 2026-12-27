import { AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, DoubleSide, Group, Line, LineBasicMaterial, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Points, PointsMaterial, Vector3 } from 'three';
import { groundAt, SPOTS } from '../places/town-plan';
import type { BeatId } from '../play/beats';
import type { Moment } from '../play/moment';
import type { StoryContext } from './common';

/**
 * Something quietly beautiful for whoever walks far: up the orchard hill and to the
 * viewpoint. A kite in the afternoon, fireflies in the orchard at night, shooting stars
 * over the sea past midnight. Nothing to press; at most one thought the first time.
 */
export function wander(c: StoryContext, beat: () => BeatId): Moment {
  const scene = c.place.scene;
  const O = SPOTS.orchard;
  const V = SPOTS.viewpoint;
  const player = (): Vector3 => c.place.actors[0].person.position;

  // A red kite tied to the orchard fence, riding the sea wind.
  const kite = new Group();
  const cloth = new Mesh(diamond(), new MeshStandardMaterial({ color: 0xc8403a, roughness: 0.7, side: DoubleSide }));
  kite.add(cloth);
  const tail = new Line(new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(3 * 12), 3)), new LineBasicMaterial({ color: 0xf0e0c0 }));
  const string = new Line(new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(3 * 2), 3)), new LineBasicMaterial({ color: 0xdedad0, transparent: true, opacity: 0.6 }));
  const anchor = new Vector3(O.x + 6, groundAt(O.x + 6, O.z + 4) + 1.0, O.z + 4);
  scene.add(kite, tail, string);

  // Fireflies: a few dozen soft points among the orchard trees.
  const N = 48;
  const fly = new Float32Array(N * 3);
  const seed = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { seed[i * 3] = Math.sin(i * 12.9) * 14; seed[i * 3 + 1] = (i * 0.37) % 1; seed[i * 3 + 2] = Math.cos(i * 7.3) * 12; }
  const flies = new Points(new BufferGeometry().setAttribute('position', new BufferAttribute(fly, 3)), new PointsMaterial({ color: 0xd8f070, size: 0.28, map: glow(), transparent: true, depthWrite: false, blending: AdditiveBlending }));
  flies.frustumCulled = false;
  scene.add(flies);

  // A shooting star: one streak that crosses part of the sky now and then.
  const streak = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map: trail(), transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false }));
  scene.add(streak);
  const star = { t: 9, next: 4, from: new Vector3(), dir: new Vector3() };

  let time = 0;
  const spot = new Vector3();
  const seen = new Set<string>();
  const think: { line: string | null } = { line: null };

  const hide = (): void => { kite.visible = tail.visible = string.visible = false; flies.visible = false; streak.visible = false; };
  hide();

  return {
    id: 'do-wander', title: 'Up the hill', notice: 'The orchard and the viewpoint, for whoever walks that far.', beats: ['afternoon', 'evening', 'late'],
    at: () => { const p = player(); return Math.hypot(p.x - O.x, p.z - O.z) < Math.hypot(p.x - V.x, p.z - V.z) ? spot.set(O.x, 0, O.z) : spot.set(V.x, 0, V.z); },
    radius: 22, leave: 40, repeat: true, actors: [], endings: {},
    update: (dt) => {
      time += dt;
      const p = player();
      const b = beat();
      const nearO = Math.hypot(p.x - O.x, p.z - O.z);
      const nearV = Math.hypot(p.x - V.x, p.z - V.z);
      // Afternoon: the kite, seen from most of the hill.
      kite.visible = tail.visible = string.visible = b === 'afternoon' && nearO < 160;
      if (kite.visible) {
        const sway = Math.sin(time * 0.7) * 1.6 + Math.sin(time * 1.9) * 0.4;
        kite.position.set(anchor.x + 5 + sway, anchor.y + 15 + Math.sin(time * 0.9) * 0.8, anchor.z + 11);
        kite.rotation.set(-0.5, 0.2 + Math.sin(time * 0.8) * 0.12, Math.sin(time * 1.3) * 0.25);
        kite.updateMatrixWorld();
        const s = string.geometry.attributes.position as BufferAttribute;
        s.setXYZ(0, anchor.x, anchor.y, anchor.z);
        s.setXYZ(1, kite.position.x, kite.position.y - 0.5, kite.position.z);
        s.needsUpdate = true;
        const t = tail.geometry.attributes.position as BufferAttribute;
        for (let i = 0; i < 12; i++) t.setXYZ(i, kite.position.x + Math.sin(time * 3 - i * 0.6) * 0.18 * i * 0.3, kite.position.y - 0.55 - i * 0.22, kite.position.z + i * 0.06);
        t.needsUpdate = true;
        if (nearO < 30 && !seen.has('kite')) { seen.add('kite'); think.line = 'Somebody tied a kite to the fence and went home. It is still flying.'; }
      }
      // Night in the orchard: fireflies, only drawn when somebody is there to see them.
      flies.visible = b === 'evening' && nearO < 60;
      if (flies.visible) {
        for (let i = 0; i < N; i++) {
          const k = i * 3;
          fly[k] = O.x + seed[k] + Math.sin(time * 0.31 + i) * 1.4;
          fly[k + 2] = O.z + seed[k + 2] + Math.cos(time * 0.27 + i * 1.3) * 1.4;
          fly[k + 1] = groundAt(fly[k], fly[k + 2]) + 0.5 + seed[k + 1] * 1.8 + Math.sin(time * 0.8 + i * 2.1) * 0.3;
        }
        (flies.geometry.attributes.position as BufferAttribute).needsUpdate = true;
        (flies.material as PointsMaterial).opacity = 0.65 + 0.35 * Math.sin(time * 2.3);
        if (nearO < 25 && !seen.has('flies')) { seen.add('flies'); think.line = 'Fireflies. I did not know we had them here.'; }
      }
      // Past midnight at the viewpoint: now and then a star falls over the sea.
      const watching = b === 'late' && nearV < 30;
      star.t += dt;
      if (watching && star.t > star.next) {
        star.t = 0;
        star.next = 5 + ((time * 7.7) % 7);
        const a = Math.sin(time * 3.1) * 0.9;
        star.from.set(V.x + Math.sin(a) * 260 - 60, 120 + ((time * 13) % 40), V.z + 300 + Math.cos(a) * 60);
        star.dir.set(Math.cos(a) * 1 + 0.3, -0.45, -0.2).normalize();
        if (!seen.has('star')) { seen.add('star'); think.line = 'There. A falling star, and nobody else up here to see it.'; }
      }
      const k = star.t / 0.9;
      streak.visible = watching && k < 1;
      if (streak.visible) {
        const len = 28;
        streak.position.copy(star.from).addScaledVector(star.dir, k * 70);
        streak.scale.set(len, 1.1, 1);
        streak.lookAt(c.stage.camera.position);
        // Lay the long side of the plane along the fall, as seen from the camera.
        streak.rotateZ(Math.atan2(-0.45, 1));
        (streak.material as MeshBasicMaterial).opacity = Math.sin(Math.PI * k);
      }
    },
    run: async (s) => {
      for (;;) {
        await s.time.until(() => think.line !== null, 1e9);
        const line = think.line;
        think.line = null;
        if (line) await s.think(line);
      }
    },
    reset: () => { hide(); star.t = 9; },
  };
}

function diamond(): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([0, 0.55, 0, -0.38, 0.05, 0, 0, -0.55, 0, 0, 0.55, 0, 0, -0.55, 0, 0.38, 0.05, 0]), 3));
  g.computeVertexNormals();
  return g;
}

function glow(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  r.addColorStop(0, 'rgba(255,255,220,1)');
  r.addColorStop(0.3, 'rgba(220,255,120,0.6)');
  r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 32, 32);
  return new CanvasTexture(c);
}

function trail(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 8;
  const g = c.getContext('2d')!;
  const r = g.createLinearGradient(0, 0, 128, 0);
  r.addColorStop(0, 'rgba(255,255,255,0)');
  r.addColorStop(0.85, 'rgba(230,240,255,0.7)');
  r.addColorStop(1, 'rgba(255,255,255,1)');
  g.fillStyle = r;
  g.fillRect(0, 2, 128, 4);
  return new CanvasTexture(c);
}
