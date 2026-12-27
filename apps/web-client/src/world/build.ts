import {
  BoxGeometry, BufferGeometry, CylinderGeometry, DoubleSide, ExtrudeGeometry, Float32BufferAttribute, Group, Matrix4, Mesh, MeshStandardMaterial, Object3D,
  Path, Quaternion, Raycaster, Shape, Vector3, type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Person } from '../character/person';
import type { Actor } from '../places/place';
import { Handling } from '../play/handling';
import type { Timeline } from '../play/timeline';
import { Walker } from '../play/walker';
import type { CollisionWorld } from './collision';
import { at, metreUV, plain, slab } from './kit';

export interface Opening { x: number; y: number; w: number; h: number }

/** One upright wall in its own XY plane, front face toward +Z, with holes cut out. */
export function wall(length: number, height: number, openings: Opening[], material: Material, thickness = 0.14): Mesh {
  const s = new Shape().moveTo(-length / 2, 0).lineTo(length / 2, 0).lineTo(length / 2, height).lineTo(-length / 2, height).closePath();
  for (const o of openings) {
    // A door reaches the floor, so lift the hole a hair to keep the outline valid.
    const y = Math.max(o.y, 0.001);
    s.holes.push(new Path().moveTo(o.x - o.w / 2, y).lineTo(o.x - o.w / 2, o.y + o.h).lineTo(o.x + o.w / 2, o.y + o.h).lineTo(o.x + o.w / 2, y).closePath());
  }
  const g = new ExtrudeGeometry(s, { depth: thickness, bevelEnabled: false });
  g.translate(0, 0, -thickness);
  const mesh = new Mesh(metreUV(g), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Flat floor or ceiling, top surface at y = 0. */
export function floor(w: number, d: number, material: Material, thickness = 0.1): Mesh {
  const g = new BoxGeometry(w, thickness, d);
  g.translate(0, -thickness / 2, 0);
  const m = new Mesh(metreUV(g), material);
  m.receiveShadow = true;
  m.castShadow = true;
  return m;
}

/** Window joinery that fits an opening, centred on it, facing +Z. */
export function windowFrame(w: number, h: number, material: MeshStandardMaterial, bars: { columns: number; rows: number[] }, depth = 0.07): Group {
  const g = new Group();
  const t = 0.05;
  g.add(at(slab(w, t, depth, material), 0, h / 2 - t / 2, 0), at(slab(w, t, depth, material), 0, -h / 2 + t / 2, 0));
  g.add(at(slab(t, h, depth, material), -w / 2 + t / 2, 0, 0), at(slab(t, h, depth, material), w / 2 - t / 2, 0, 0));
  for (let i = 1; i < bars.columns; i++) g.add(at(slab(0.036, h, depth * 0.7, material), -w / 2 + (w * i) / bars.columns, 0, 0));
  for (const y of bars.rows) g.add(at(slab(w, 0.03, depth * 0.6, material), 0, y, 0));
  return g;
}

/** Gathered curtain hanging in its own XY plane from y = 0 downward. */
export function curtain(w: number, h: number, folds: number, material: MeshStandardMaterial, seed = 0): Mesh {
  const nx = folds * 14;
  const ny = 18;
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const u = i / nx;
    const v = j / ny;
    const phase = u * folds * Math.PI * 2 + Math.sin(u * 5 + seed) * 0.7 + Math.sin(v * 2.2 + u * 9 + seed) * 0.35 * v;
    const depth = 0.03 + 0.02 * Math.sin(u * 7 + seed * 2);
    pos.push((u - 0.5) * w * (1 + 0.05 * v) + Math.cos(phase) * 0.008, -v * h, Math.sin(phase) * depth * (0.55 + 0.45 * v));
    uv.push(u * w * 2.1, -v * h);
    if (i < nx && j < ny) {
      const k = j * (nx + 1) + i;
      index.push(k, k + nx + 1, k + 1, k + 1, k + nx + 1, k + nx + 2);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  const m = material.clone();
  m.side = DoubleSide;
  m.onBeforeCompile = material.onBeforeCompile;
  m.customProgramCacheKey = material.customProgramCacheKey;
  const mesh = new Mesh(g, m);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export interface Door { group: Group; leaf: Group; handle: Vector3; open: (amount: number) => void }

/** Panelled door in its own XY plane, hinged on -X, front toward +Z. */
export function door(w: number, h: number, material: MeshStandardMaterial, trim: MeshStandardMaterial): Door {
  const group = new Group();
  const leaf = new Group();
  leaf.position.set(-w / 2, 0, -0.02);
  const body = at(slab(w - 0.012, h - 0.01, 0.042, material, 0.003), w / 2, h / 2, 0);
  leaf.add(body);
  for (const [y, ph] of [[0.5, 0.72], [1.42, 0.86]]) {
    for (const z of [0.022, -0.022]) {
      leaf.add(at(slab(w - 0.24, ph, 0.008, material, 0.003), w / 2, y, z));
      leaf.add(at(slab(w - 0.32, ph - 0.08, 0.014, material, 0.006), w / 2, y, z));
    }
  }
  const brass = plain(0xa08350, 0.32, 1);
  for (const side of [1, -1]) {
    const plate = at(slab(0.04, 0.17, 0.006, brass, 0.002), w - 0.075, 1.02, side * 0.025);
    const stem = new Mesh(new CylinderGeometry(0.008, 0.008, 0.05, 12), brass);
    stem.rotation.x = Math.PI / 2;
    stem.position.set(w - 0.075, 1.05, side * 0.045);
    const lever = at(slab(0.12, 0.018, 0.014, brass, 0.006), w - 0.125, 1.05, side * 0.068);
    stem.castShadow = true;
    leaf.add(plate, stem, lever);
  }
  group.add(leaf);
  const t = 0.07;
  group.add(at(slab(t, h + t, 0.05, trim), -w / 2 - t / 2, (h + t) / 2, 0.02), at(slab(t, h + t, 0.05, trim), w / 2 + t / 2, (h + t) / 2, 0.02), at(slab(w + t * 2, t, 0.05, trim), 0, h + t / 2, 0.02));
  return { group, leaf, handle: new Vector3(w / 2 - 0.125, 1.05, 0.05), open: (a) => { leaf.rotation.y = -a; } };
}

const ray = new Raycaster();
const down = new Vector3(0, -1, 0);

/** Height of the first surface below a point, so props rest on things exactly. */
export function surfaceY(root: Object3D, x: number, z: number, from = 3): number {
  root.updateMatrixWorld(true);
  ray.set(new Vector3(x, from, z), down);
  const hit = ray.intersectObject(root, true)[0];
  return hit ? hit.point.y : 0;
}

/** Turn a direction pair into a palm target: fingers along `along`, palm facing `palm`. */
export function palmAt(position: Vector3, along: Vector3, palm: Vector3): Matrix4 {
  const y = along.clone().normalize();
  const z = palm.clone().addScaledVector(y, -palm.dot(y)).normalize();
  return new Matrix4().makeBasis(new Vector3().crossVectors(y, z), y, z).setPosition(position);
}

export function pose(x: number, y: number, z: number, q = new Quaternion()): Matrix4 {
  return new Matrix4().compose(new Vector3(x, y, z), q, new Vector3(1, 1, 1));
}

export function actor(name: string, person: Person, world: CollisionWorld, time: Timeline): Actor {
  return { name, person, walker: new Walker(person, world), hands: new Handling(person, time) };
}

/**
 * Join everything that never moves into one mesh per material. Hundreds of draw calls
 * become a few dozen, which matters for shadows and for baking.
 */
export function freeze(root: Object3D, keep: (o: Object3D) => boolean = () => false): void {
  root.updateMatrixWorld(true);
  const groups = new Map<string, { material: Material; geometries: BufferGeometry[]; cast: boolean; receive: boolean }>();
  const done: Mesh[] = [];
  const inverse = root.matrixWorld.clone().invert();
  const visit = (o: Object3D): void => {
    if (keep(o) || !o.visible) return;
    const mesh = o as Mesh;
    if (mesh.isMesh && !Array.isArray(mesh.material) && (mesh.material as MeshStandardMaterial).isMeshStandardMaterial && !(mesh as { isSkinnedMesh?: boolean }).isSkinnedMesh) {
      const names = ['position', 'normal', 'uv'];
      let g = mesh.geometry;
      if (names.every((n) => g.attributes[n])) {
        const signature = names.map((n) => `${g.attributes[n].itemSize}`).join();
        g = g.index ? g.toNonIndexed() : g.clone();
        for (const n of Object.keys(g.attributes)) if (!names.includes(n)) g.deleteAttribute(n);
        for (const n of names) {
          // Compressed props use small integer types; merging needs plain floats.
          const a = g.attributes[n];
          const f = new Float32Array(a.count * a.itemSize);
          for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) f[i * a.itemSize + c] = a.getComponent(i, c);
          g.setAttribute(n, new Float32BufferAttribute(f, a.itemSize));
        }
        g.morphAttributes = {};
        const m = inverse.clone().multiply(mesh.matrixWorld);
        g.applyMatrix4(m);
        if (m.determinant() < 0) {
          for (const n of names) {
            const a = g.attributes[n];
            for (let i = 0; i < a.count; i += 3) for (let c = 0; c < a.itemSize; c++) {
              const v = a.getComponent(i + 1, c);
              a.setComponent(i + 1, c, a.getComponent(i + 2, c));
              a.setComponent(i + 2, c, v);
            }
          }
        }
        const mat = mesh.material as Material;
        const key = `${mat.uuid}|${mesh.castShadow}|${mesh.receiveShadow}|${signature}`;
        let e = groups.get(key);
        if (!e) groups.set(key, e = { material: mat, geometries: [], cast: mesh.castShadow, receive: mesh.receiveShadow });
        e.geometries.push(g);
        done.push(mesh);
      }
    }
    for (const c of [...o.children]) visit(c);
  };
  visit(root);
  for (const m of done) {
    if (m.children.length) m.geometry = new BufferGeometry();
    else m.removeFromParent();
  }
  for (const { material, geometries, cast, receive } of groups.values()) {
    const g = mergeGeometries(geometries);
    if (!g) throw new Error('Could not merge static geometry');
    const mesh = new Mesh(g, material);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    mesh.name = `static_${material.name}`;
    root.add(mesh);
  }
}
