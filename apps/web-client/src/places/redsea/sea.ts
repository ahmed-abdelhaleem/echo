import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, ShaderMaterial, type Vector3 } from 'three';
import type { OpenBuild } from '../../open/build';
import { reef, type Reef } from '../../open/reef';
import type { Point } from '../../open/types';
import { PALETTES, water, type Water } from '../../open/water';
import { ground, onLivingReef, REEF, SEA_Y } from './plan';

/**
 * The Red Sea: the harbour basin, the outer water, the turquoise lagoon over sand, the living
 * reef crest at x 158..178, the drop-off past x 182 and the open blue. One water, one reef.
 */

/** Coral heads (bommies) out in the lagoon, beside the crest: the turtle moment's clam is on the one at (114.4, 110.2). */
export const BOMMIES: readonly (Point & { r: number })[] = [
  { x: 114.4, z: 110.2, r: 1.6 }, { x: 121, z: 96, r: 2.2 }, { x: 132, z: 124, r: 2.6 }, { x: 140, z: 84, r: 2.0 },
  { x: 118, z: 140, r: 1.8 }, { x: 146, z: 150, r: 2.8 }, { x: 128, z: 70, r: 1.6 }, { x: 150, z: 112, r: 2.4 },
  { x: 136, z: 172, r: 2.0 }, { x: 108, z: 164, r: 1.4 },
];

const onBommie = (x: number, z: number, pad = 0): boolean => BOMMIES.some((b) => Math.hypot(x - b.x, z - b.z) < b.r + pad);

/** Living coral underfoot (crest or a head): she stays swimming. */
export const alwaysSwim = (x: number, z: number): boolean => onLivingReef(x, z) || onBommie(x, z, 0.6);

export interface Sea { water: Water; reef: Reef; update(camera: Vector3): void }

/**
 * Far under the open sea, a low skirt round the eye in the open water's own colour.
 *
 * Why: the shared sea floor runs on to the horizon drawn just inside the far plane (1400 m here),
 * where its depth is behind the sky dome's (drawn at 0.99999): straight ahead, in a lens a few
 * pixels under the horizon, a look through the clear water then found the pale sky, the white bar
 * out from the beach. The skirt rises from 10 m down at 700 m to just under the surface at 1100 m,
 * well inside the far plane, so every low look past 600 m (where the surface is not yet opaque)
 * ends on it. It is shown only over the sea (east of x 60), never under the land.
 * (Alternative considered: a shorter far plane; it would have cut the mountains behind the town.)
 */
function skirt(b: OpenBuild, sea: Water): Mesh {
  const n = 96;
  const ring: [number, number][] = [[700, -10], [900, -4], [1100, -0.5]];
  const pos = new Float32Array(n * ring.length * 3);
  for (let j = 0; j < ring.length; j++) for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pos.set([Math.cos(a) * ring[j][0], ring[j][1], Math.sin(a) * ring[j][0]], (j * n + i) * 3);
  }
  const index: number[] = [];
  for (let j = 0; j < ring.length - 1; j++) for (let i = 0; i < n; i++) {
    const a = j * n + i, c = j * n + ((i + 1) % n);
    index.push(a, c, a + n, c, c + n, a + n);
  }
  const g = b.own.add(new BufferGeometry());
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setIndex(index);
  const m = b.own.add(new ShaderMaterial({
    uniforms: sea.tint.uniforms,
    side: DoubleSide,
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() { vec4 w = modelMatrix * vec4( position, 1.0 ); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      ${sea.tint.glsl}
      varying vec3 vWorld;
      void main() {
        if ( vWorld.x < 60.0 ) discard;
        gl_FragColor = vec4( waterHaze( normalize( cameraPosition - vWorld ), 0.0 ), 1.0 );
      }`,
  }));
  const mesh = new Mesh(g, m);
  mesh.name = 'open sea skirt';
  mesh.frustumCulled = false;
  mesh.position.y = SEA_Y;
  return mesh;
}

export async function buildSea(b: OpenBuild): Promise<Sea> {
  const bed = await b.kit.surface('sand_03', { size: 2.4, color: 0xfff0d2, grey: true, env: 0.2 });
  const quality = (): typeof b.stage.quality => b.stage.quality;
  const sea = water({
    mode: 'sea', level: SEA_Y,
    // A finger's width deeper than the land under the beach's own sheet, so the two never fight.
    depth: (x, z) => -ground(x, z) + (x < 97 && z > 44 ? 0.03 : 0),
    area: { x0: 56, x1: 215, z0: -195, z1: 195 }, palette: PALETTES.reef,
    swell: { height: 0.28, length: 24, toward: [-0.85, 0.5] }, alwaysSwim, own: b.own, quality,
    bed: { material: bed, cell: 1 },
  });
  b.scene.add(sea.group);
  const life = reef({
    water: sea, bed: ground,
    cover: (x, z) => {
      if (onLivingReef(x, z)) {
        // Thickest along the crest's middle, ragged at its edges.
        const edge = Math.min(x - REEF.crest.x0, REEF.crest.x1 - x);
        return Math.min(1, 0.45 + edge * 0.12) * (0.75 + 0.25 * Math.sin(z * 0.21) * Math.sin(z * 0.07 + 1));
      }
      if (x > REEF.crest.x1 && x < REEF.drop + 4) return 0.55;
      for (const m of BOMMIES) { const d = Math.hypot(x - m.x, z - m.z); if (d < m.r) return 0.9 * (1 - d / m.r) + 0.3; }
      return 0;
    },
    area: { x0: 104, x1: 186, z0: 44, z1: 192 },
    // The clam Adam waves at (sea-turtle) is exactly where the story leads him.
    heads: 1800, rock: 1000, clams: 9, clamsAt: [{ x: BOMMIES[0].x, z: BOMMIES[0].z }], anemone: { x: 166, z: 104 }, ray: { x: 124, z: 102 },
    turtle: [{ x: 184, z: 70, y: -3.2 }, { x: 186, z: 110, y: -3.6 }, { x: 184, z: 150, y: -3.2 }, { x: 188, z: 110, y: -4 }],
    seed: 7, own: b.own, quality, near: 110,
  });
  b.scene.add(life.group);
  const far = skirt(b, sea);
  b.scene.add(far);
  return { water: sea, reef: life, update: (camera) => far.position.set(Math.round(camera.x / 4) * 4, SEA_Y, Math.round(camera.z / 4) * 4) };
}
