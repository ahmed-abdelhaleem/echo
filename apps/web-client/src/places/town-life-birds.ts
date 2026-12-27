import { BoxGeometry, Color, ConeGeometry, SphereGeometry, BufferGeometry, Float32BufferAttribute, InstancedMesh, MeshStandardMaterial, Object3D, Quaternion, Vector3, type Vector3 as V3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Hour } from '../play/beats';
import type { TownBuild } from './town-build';
import { BLOCKS, groundAt } from './town-plan';

/** Gulls over the harbour and pigeons on the square. Six draw calls for all of them. */
export interface Birds {
  setHour(hour: Hour): void;
  update(dt: number, now: number, camera: V3, people: readonly { x: number; z: number }[], player: { x: number; z: number } | null): void;
}

/** A body as a small tapered spindle with a tail, built along +Z (beak forward). */
function body(length: number, width: number, height: number): BufferGeometry {
  const ring = [[0, 1], [0.7, 0.7], [1, 0], [0.7, -0.75], [0, -1], [-0.7, -0.75], [-1, 0], [-0.7, 0.7]];
  const stations: [number, number][] = [[0.5, 0.05], [0.38, 0.55], [0.15, 1], [-0.15, 0.85], [-0.38, 0.4], [-0.5, 0.12]];
  const pos: number[] = [];
  const idx: number[] = [];
  for (const [z, r] of stations) for (const [x, y] of ring) pos.push(x * width * 0.5 * r, y * height * 0.5 * r, z * length);
  const n = ring.length;
  for (let s = 0; s < stations.length - 1; s++) for (let i = 0; i < n; i++) {
    const a = s * n + i;
    const b = s * n + ((i + 1) % n);
    idx.push(a, a + n, b, b, a + n, b + n);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // A round head up front, and a short beak.
  const head = new SphereGeometry(height * 0.36, 8, 6).translate(0, height * 0.42, length * 0.4);
  const beak = new ConeGeometry(height * 0.09, height * 0.36, 5).rotateX(Math.PI / 2).translate(0, height * 0.38, length * 0.4 + height * 0.46);
  return mergeGeometries([g, head.deleteAttribute('uv'), beak.deleteAttribute('uv')])!;
}

/** One wing, root at the origin, reaching out along +X; flapped by rotating about Z. */
function wing(span: number, chord: number): BufferGeometry {
  const p = [0, 0, chord * 0.5, span * 0.45, 0.01, chord * 0.45, span, 0, -chord * 0.1, span * 0.5, 0, -chord * 0.55, 0, 0, -chord * 0.5];
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(p, 3));
  g.setIndex([0, 1, 4, 1, 3, 4, 1, 2, 3]);
  g.computeVertexNormals();
  return g;
}

/**
 * A pigeon you know at a glance: blue-grey back, a darker head, the green and violet sheen
 * on the neck, a pinkish breast, a dark band at the tail, short coral legs.
 */
function pigeonShape(): BufferGeometry {
  const L = 0.32;
  const H = 0.14;
  const legs = [-1, 1].map((s) => new BoxGeometry(0.014, 0.07, 0.014).translate(s * 0.028, -0.095, 0.01).deleteAttribute('uv'));
  const feet = [-1, 1].map((s) => new BoxGeometry(0.03, 0.008, 0.05).translate(s * 0.028, -0.128, 0.025).deleteAttribute('uv'));
  const g = mergeGeometries([body(L, 0.15, H), ...legs, ...feet])!;
  const pos = g.attributes.position;
  const col: number[] = [];
  const c = new Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (y < -0.085) c.set(0xc4524a);
    else if (z > L * 0.4 + H * 0.4) c.set(0x2a2622);
    else if (z > L * 0.36 && y > H * 0.2) c.set(0x565c6a);
    else if (z > L * 0.14 && y > -H * 0.1) c.set(x > 0 ? 0x3f7a5e : 0x6a4a80).lerp(new Color(0x4f5a6a), 0.25);
    else if (z > -L * 0.1 && y < 0) c.set(0x9c8c98);
    else if (z < -L * 0.36) c.set(0x33363e);
    else c.set(0x8a909c);
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  return g;
}

/** A pigeon's wing: pale grey with two dark bars, the tip near black. */
function pigeonWing(span: number, chord: number, flip: number): BufferGeometry {
  const g = wing(span, chord).scale(flip, 1, 1);
  const tones = [0x9aa0ac, 0x5a5e68, 0x2a2c32, 0x4a4e58, 0x8a909c];
  const c = new Color();
  g.setAttribute('color', new Float32BufferAttribute(tones.flatMap((t) => c.set(t).toArray()), 3));
  return g;
}

interface Bird { x: number; y: number; z: number; yaw: number; pitch: number; bank: number; flap: number; rate: number; phase: number; mode: 'ground' | 'fly' | 'glide'; t: number; hx: number; hz: number; vy: number; peck: number }

const o = new Object3D();
const q = new Quaternion();
const AXIS_Z = new Vector3(0, 0, 1);
const hinge = new Vector3();

export function birds(c: TownBuild): Birds {
  const gullMat = new MeshStandardMaterial({ color: 0xe9e7e2, roughness: 0.8, side: 2 });
  const gullWingMat = new MeshStandardMaterial({ color: 0xc4c8cc, roughness: 0.8, side: 2 });
  const pigeonMat = new MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.8, side: 2 });
  const GULLS = 9;
  const PIGEONS = 14;
  const make = (geo: BufferGeometry, mat: MeshStandardMaterial, count: number): InstancedMesh => {
    const m = new InstancedMesh(geo, mat, count);
    m.frustumCulled = false;
    m.castShadow = false;
    m.receiveShadow = false;
    c.scene.add(m);
    return m;
  };
  const gullBody = make(body(0.42, 0.13, 0.12), gullMat, GULLS);
  const gullL = make(wing(0.6, 0.2), gullWingMat, GULLS);
  const gullR = make(wing(0.6, 0.2).scale(-1, 1, 1), gullWingMat, GULLS);
  const pigeonBody = make(pigeonShape(), pigeonMat, PIGEONS);
  const pigeonL = make(pigeonWing(0.28, 0.13, 1), pigeonMat, PIGEONS);
  const pigeonR = make(pigeonWing(0.28, 0.13, -1), pigeonMat, PIGEONS);
  pigeonBody.castShadow = true;

  let seed = 5;
  const rnd = (): number => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const sq = BLOCKS.market;
  /** Pigeons keep to the open middle of the square, round the fountain. */
  const ground = (): { x: number; z: number } => ({ x: 14 + rnd() * 24, z: 18 + rnd() * 16 });
  const gulls: Bird[] = [];
  for (let i = 0; i < GULLS; i++) {
    gulls.push({ x: -80 + rnd() * 160, y: 9 + rnd() * 14, z: 66 + rnd() * 40, yaw: rnd() * 6.28, pitch: 0, bank: 0, flap: 0, rate: 3 + rnd(), phase: rnd() * 6, mode: 'glide', t: rnd() * 10, hx: 0, hz: 0, vy: 0, peck: 0 });
  }
  const pigeons: Bird[] = [];
  for (let i = 0; i < PIGEONS; i++) {
    const g = ground();
    pigeons.push({ x: g.x, y: groundAt(g.x, g.z), z: g.z, yaw: rnd() * 6.28, pitch: 0, bank: 0, flap: 0, rate: 9, phase: rnd() * 6, mode: 'ground', t: rnd() * 3, hx: g.x, hz: g.z, vy: 0, peck: 0 });
  }
  let roosting = false;

  const write = (mesh: InstancedMesh, i: number, b: Bird, side: number, scale = 1): void => {
    o.position.set(b.x, b.y, b.z);
    o.rotation.set(b.pitch, b.yaw, b.bank, 'YXZ');
    if (side !== 0 && b.mode === 'ground') {
      // Folded wings lie inside the body's outline.
      o.scale.setScalar(0);
    } else o.scale.setScalar(1);
    if (side !== 0) {
      // Wings hinge at the shoulders, a little above and ahead of the middle.
      o.position.add(hinge.set(side * 0.03 * scale, 0.02 * scale, 0.02 * scale).applyQuaternion(o.quaternion));
      o.quaternion.multiply(q.setFromAxisAngle(AXIS_Z, side * b.flap));
    }
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
  };

  return {
    setHour: (hour) => {
      roosting = hour !== 'golden';
      gullBody.count = gullL.count = gullR.count = hour === 'late' ? 2 : hour === 'night' ? 4 : GULLS;
      pigeonBody.visible = pigeonL.visible = pigeonR.visible = !roosting;
    },
    update: (dt, now, _camera, people, player) => {
      for (let i = 0; i < gullBody.count; i++) {
        const g = gulls[i];
        g.t -= dt;
        // Wide lazy circles over the water, a few flaps now and then.
        if (g.t <= 0) { g.mode = g.mode === 'glide' ? 'fly' : 'glide'; g.t = g.mode === 'fly' ? 1.2 + rnd() * 1.5 : 4 + rnd() * 6; g.hx = -90 + rnd() * 180; g.hz = 68 + rnd() * 40; }
        const want = Math.atan2(g.hx - g.x, g.hz - g.z);
        let off = want - g.yaw;
        off = Math.atan2(Math.sin(off), Math.cos(off));
        const turn = Math.max(-0.45, Math.min(0.45, off)) * dt;
        g.yaw += turn;
        g.bank = -turn / Math.max(dt, 1e-3) * 0.9;
        const speed = g.mode === 'fly' ? 7 : 6;
        g.x += Math.sin(g.yaw) * speed * dt;
        g.z += Math.cos(g.yaw) * speed * dt;
        g.y += (Math.sin(now * 0.3 + g.phase) * 0.4 + (g.mode === 'fly' ? 0.5 : -0.25)) * dt;
        g.y = Math.max(6, Math.min(26, g.y));
        g.flap = g.mode === 'fly' ? Math.sin(now * g.rate * 6.28 + g.phase) * 0.6 + 0.1 : 0.12 + Math.sin(now * 0.8 + g.phase) * 0.04;
        write(gullBody, i, g, 0);
        write(gullL, i, g, 1);
        write(gullR, i, g, -1);
      }
      gullBody.instanceMatrix.needsUpdate = gullL.instanceMatrix.needsUpdate = gullR.instanceMatrix.needsUpdate = true;
      if (roosting) return;
      for (let i = 0; i < PIGEONS; i++) {
        const b = pigeons[i];
        if (b.mode === 'ground') {
          // Someone close: everybody near takes off at once.
          let scared = false;
          for (const p of people) if (Math.abs(p.x - b.x) < 2.2 && Math.abs(p.z - b.z) < 2.2) { scared = true; break; }
          if (player && Math.hypot(player.x - b.x, player.z - b.z) < 2.6) scared = true;
          if (scared) {
            b.mode = 'fly';
            b.t = 5 + rnd() * 6;
            b.vy = 3.2 + rnd();
            const away = Math.atan2(b.x - (player?.x ?? b.x - 1), b.z - (player?.z ?? b.z));
            b.yaw = away + (rnd() - 0.5) * 1.2;
            continue;
          }
          b.t -= dt;
          if (b.t <= 0) { b.t = 0.8 + rnd() * 2.5; b.hx = b.x + (rnd() - 0.5) * 1.6; b.hz = b.z + (rnd() - 0.5) * 1.6; b.peck = rnd() < 0.5 ? 1.2 : 0; }
          const dx = b.hx - b.x;
          const dz = b.hz - b.z;
          const d = Math.hypot(dx, dz);
          if (d > 0.05) {
            b.yaw = Math.atan2(dx, dz);
            const s = Math.min(0.35, d * 2) * dt;
            b.x += (dx / d) * s;
            b.z += (dz / d) * s;
            b.phase += dt * 14;
          }
          b.peck = Math.max(0, b.peck - dt);
          b.pitch = b.peck > 0 ? Math.max(0, Math.sin(now * 11 + i)) * 0.5 : Math.sin(b.phase) * 0.06;
          b.y = groundAt(b.x, b.z) + 0.135 + Math.abs(Math.sin(b.phase)) * 0.012;
          b.flap = 1.35;
          b.bank = 0;
        } else {
          // Up, a loop over the square, then down somewhere quiet.
          b.t -= dt;
          const land = b.t <= 0;
          if (land && b.vy >= -0.1) { const g = ground(); b.hx = g.x; b.hz = g.z; b.vy = -0.2; }
          const tx = land ? b.hx : sq.x0 + 25 + Math.sin(now * 0.4 + i) * 14;
          const tz = land ? b.hz : sq.z0 + 16 + Math.cos(now * 0.4 + i) * 10;
          const want = Math.atan2(tx - b.x, tz - b.z);
          let off = want - b.yaw;
          off = Math.atan2(Math.sin(off), Math.cos(off));
          b.yaw += Math.max(-2, Math.min(2, off)) * dt;
          b.bank = -Math.max(-2, Math.min(2, off)) * 0.25;
          const d = Math.hypot(tx - b.x, tz - b.z);
          const speed = land ? Math.min(5, d * 1.2 + 0.5) : 5.5;
          b.x += Math.sin(b.yaw) * speed * dt;
          b.z += Math.cos(b.yaw) * speed * dt;
          const floor = groundAt(b.x, b.z) + 0.135;
          if (land) b.y += (floor - b.y) * Math.min(1, dt * (d < 3 ? 3 : 0.8));
          else { b.vy = Math.max(b.vy - dt * 1.6, 0); b.y = Math.min(b.y + b.vy * dt, floor + 7); }
          b.pitch = land ? -0.15 : -0.25 * Math.min(1, b.vy);
          b.flap = Math.sin(now * 13 + i) * 0.75;
          if (land && d < 0.3 && b.y - floor < 0.12) { b.mode = 'ground'; b.t = 1 + rnd() * 2; b.hx = b.x; b.hz = b.z; }
        }
        write(pigeonBody, i, b, 0);
        write(pigeonL, i, b, 1, 0.6);
        write(pigeonR, i, b, -1, 0.6);
      }
      pigeonBody.instanceMatrix.needsUpdate = pigeonL.instanceMatrix.needsUpdate = pigeonR.instanceMatrix.needsUpdate = true;
    },
  };
}
