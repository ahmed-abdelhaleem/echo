import {
  BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, RepeatWrapping, Vector3, type BufferAttribute, type Scene,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { painted, seeded } from '../world/models';
import { SEE_THROUGH, SEE_THROUGH_GLSL } from '../render/see-through';
import { AIR } from './town-sky-dome';

export type TreeKind = 'oak' | 'lime' | 'birch' | 'pine' | 'apple' | 'shrub';

/** Shape of each kind: overall height, crown and trunk, and how many leaf cards fill the crown. */
const SHAPES: Record<TreeKind, { height: number; crownBase: number; radius: number; squash: number; trunk: number; cards: number; card: number; cone?: boolean; leaf: number; fruit?: boolean }> = {
  oak: { height: 11, crownBase: 3.2, radius: 4.4, squash: 0.78, trunk: 0.36, cards: 210, card: 1.75, leaf: 0x58733a },
  lime: { height: 9, crownBase: 2.6, radius: 2.7, squash: 1.25, trunk: 0.2, cards: 140, card: 1.4, leaf: 0x647f3a },
  birch: { height: 10, crownBase: 3.5, radius: 2.3, squash: 1.45, trunk: 0.14, cards: 120, card: 1.2, leaf: 0x7f9848 },
  pine: { height: 13, crownBase: 2.6, radius: 3, squash: 1, trunk: 0.25, cards: 130, card: 1.5, cone: true, leaf: 0x3a5534 },
  /** A clipped garden shrub: a low dense mound of the same leaves on a few short stems. */
  shrub: { height: 1.1, crownBase: 0.12, radius: 0.62, squash: 0.72, trunk: 0.035, cards: 48, card: 0.5, leaf: 0x5e7c3c },
  apple: { height: 4.4, crownBase: 1.3, radius: 1.9, squash: 0.72, trunk: 0.13, cards: 90, card: 1.05, leaf: 0x7c9c48, fruit: true },
};

export interface TreeSpot { kind: TreeKind; x: number; y: number; z: number; scale: number; yaw: number; /** In a planter: the planter is its blocker. */ planted?: boolean }

/**
 * A leafy branch painted once: boughs fork from one foot and carry leaves along both sides. Its
 * outline is ragged like a branch, never a disc, so crowns built from it do not look like balls.
 */
function leafTexture(fruit: boolean): ReturnType<typeof painted> {
  const r = seeded(fruit ? 91 : 17);
  const S = 1024;
  const t = painted(S, S, (c) => {
    c.clearRect(0, 0, S, S);
    const leaf = (x: number, y: number, a: number, size: number, l: number): void => {
      c.save();
      c.translate(x, y);
      c.rotate(a);
      c.scale(size, size * (0.75 + r() * 0.35));
      c.fillStyle = `hsl(${74 + r() * 30}, ${30 + r() * 22}%, ${l}%)`;
      c.beginPath();
      c.moveTo(0, 0);
      c.bezierCurveTo(0.25, -0.36, 0.72, -0.3, 1, 0);
      c.bezierCurveTo(0.72, 0.3, 0.25, 0.36, 0, 0);
      c.fill();
      // One half of a leaf always turns a little more to the light.
      c.fillStyle = `hsla(68, 45%, ${l + 16}%, 0.35)`;
      c.beginPath();
      c.moveTo(0, 0);
      c.bezierCurveTo(0.25, -0.36, 0.72, -0.3, 1, 0);
      c.fill();
      c.restore();
    };
    const twig = (x: number, y: number, a: number, length: number, depth: number, l: number): void => {
      const step = 17;
      const steps = Math.max(Math.round(length / step), 2);
      for (let i = 0; i < steps; i++) {
        const k = i / steps;
        a += (r() - 0.5) * 0.22;
        const nx = x + Math.cos(a) * step;
        const ny = y + Math.sin(a) * step;
        c.strokeStyle = '#4a4030';
        c.lineWidth = (depth * 3 + 2) * (1 - k * 0.6);
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(nx, ny);
        c.stroke();
        x = nx;
        y = ny;
        if (Math.min(x, y, S - x, S - y) < 58) break;
        // Side twigs shorten toward the tip, so the branch ends in a point.
        if (depth > 0 && i > 0) for (const side of [-1, 1]) if (r() < (depth > 1 ? 0.3 : 0.16)) twig(x, y, a + side * (0.6 + r() * 0.4), length * (0.44 - k * 0.26) * (0.7 + r() * 0.6), depth - 1, l + (r() - 0.4) * 10);
        if (depth < 2 || k > 0.6) for (const side of [-1, 1]) if (r() < 0.72) leaf(x, y, a + side * (0.45 + r() * 0.7), 36 + r() * 18, l + r() * 14);
      }
      leaf(x, y, a, 50, l + 10);
    };
    // Three boughs from one foot at the edge, spread like fingers, the darkest behind.
    const foot = S * 0.93;
    twig(S / 2, foot, -Math.PI / 2 - 0.66, S * 0.62, 2, 30);
    twig(S / 2, foot, -Math.PI / 2 + 0.6, S * 0.66, 2, 33);
    twig(S / 2, foot, -Math.PI / 2 + 0.04, S * 0.84, 2, 40);
    if (fruit) for (let i = 0; i < 26; i++) {
      c.fillStyle = r() > 0.4 ? '#b8322a' : '#c9a23a';
      c.beginPath();
      c.arc(S * 0.24 + r() * S * 0.52, S * 0.24 + r() * S * 0.52, 11 + r() * 5, 0, 7);
      c.fill();
    }
  });
  t.premultiplyAlpha = false;
  return t;
}

/** Bark: long broken ridges along the trunk, or pale paper skin with dark dashes for birches. */
function barkTexture(birch: boolean): ReturnType<typeof painted> {
  const r = seeded(birch ? 5 : 31);
  const S = 256;
  const t = painted(S, S, (c) => {
    c.fillStyle = birch ? '#cfcabf' : '#6d6052';
    c.fillRect(0, 0, S, S);
    for (let i = 0; i < (birch ? 70 : 420); i++) {
      const x = r() * S;
      const y = r() * S;
      c.fillStyle = birch ? `rgba(38, 34, 30, ${0.35 + r() * 0.5})` : r() < 0.6 ? `rgba(30, 24, 19, ${0.25 + r() * 0.4})` : `rgba(158, 144, 124, ${0.15 + r() * 0.25})`;
      const w = birch ? 8 + r() * 34 : 2 + r() * 4;
      const h = birch ? 1.5 + r() * 3.5 : 14 + r() * 46;
      // Drawn again one tile over, so the wrap has no seam.
      for (const dx of [0, -S]) for (const dy of [0, -S]) c.fillRect(x + dx, y + dy, w, h);
    }
  });
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

/** Trunk and a few limbs reaching into the crown, as one geometry. */
function trunk(kind: TreeKind, r: () => number): BufferGeometry {
  const s = SHAPES[kind];
  const parts: BufferGeometry[] = [];
  const main = new CylinderGeometry(s.trunk * 0.55, s.trunk, kind === 'pine' ? s.height * 0.9 : s.crownBase + s.radius * 0.6, 10, 3);
  main.translate(0, (kind === 'pine' ? s.height * 0.9 : s.crownBase + s.radius * 0.6) / 2, 0);
  parts.push(main);
  if (kind !== 'pine') {
    const limbs = kind === 'oak' ? 5 : 3;
    for (let i = 0; i < limbs; i++) {
      const len = s.radius * (0.45 + r() * 0.2);
      const b = new CylinderGeometry(s.trunk * 0.22, s.trunk * 0.5, len, 5, 1);
      b.translate(0, len / 2, 0);
      const lean = 0.6 + r() * 0.5;
      b.applyMatrix4(new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromAxisAngle(new Vector3(Math.cos(i * 2.4), 0, Math.sin(i * 2.4)), lean)));
      b.translate(0, s.crownBase * (0.75 + r() * 0.3), 0);
      parts.push(b);
    }
  }
  // Bark runs in metres along each limb, once round every 0.8 m of girth.
  parts.forEach((g, i) => {
    const { radiusBottom, height } = (g as CylinderGeometry).parameters;
    const uv = g.attributes.uv as BufferAttribute;
    const round = Math.max(Math.round((radiusBottom * Math.PI * 2) / 0.8), 1);
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * round + i * 0.37, uv.getY(k) * height * 0.7);
  });
  return mergeGeometries(parts)!;
}

/**
 * The crown: leaf cards scattered through an ellipsoid (or a cone for pines), each turned at
 * random, with normals pointing out from the crown's middle so it shades like one soft mass.
 */
function crown(kind: TreeKind, r: () => number): BufferGeometry {
  const s = SHAPES[kind];
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const centre = new Vector3(0, s.crownBase + s.radius * s.squash, 0);
  const p = new Vector3();
  const a = new Vector3();
  const b = new Vector3();
  const n = new Vector3();
  const q = new Quaternion();
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let i = 0; i < s.cards; i++) {
    // Denser toward the outside, where leaves catch light.
    const u = Math.pow(r(), 0.45);
    const th = r() * Math.PI * 2;
    const ph = Math.acos(2 * r() - 1);
    if (s.cone) {
      const h = r();
      const rad = (1 - h) * s.radius * u;
      p.set(Math.cos(th) * rad, s.crownBase + h * (s.height - s.crownBase), Math.sin(th) * rad);
    } else {
      p.set(Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th)).multiplyScalar(u * s.radius);
      p.y *= s.squash;
      p.add(centre);
    }
    q.setFromAxisAngle(new Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), r() * Math.PI);
    a.set(1, 0, 0).applyQuaternion(q);
    b.set(0, 1, 0).applyQuaternion(q);
    const size = s.card * (0.85 + r() * 0.6) / 2;
    // Deep inside the crown little sky reaches: darker there, and darker low down.
    const height = s.cone ? (p.y - s.crownBase) / (s.height - s.crownBase) : (p.y - centre.y) / (s.radius * s.squash) * 0.5 + 0.5;
    const shade = (0.42 + u * 0.62) * (0.78 + height * 0.3);
    const quad = corners.map(([cu, cv]) => p.clone().addScaledVector(a, cu * size).addScaledVector(b, cv * size));
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const v = quad[k];
      pos.push(v.x, v.y, v.z);
      // The normal of the crown's own rounded surface (an ellipsoid, or a cone), lifted a little
      // toward the sky: the whole crown shades as one soft ball.
      if (s.cone) n.set(v.x, s.radius * 0.45, v.z);
      else n.set(v.x - centre.x, (v.y - centre.y) / (s.squash * s.squash), v.z - centre.z);
      n.normalize();
      n.y += 0.25;
      n.normalize();
      nor.push(n.x, n.y, n.z);
      uv.push((corners[k][0] + 1) / 2, (corners[k][1] + 1) / 2);
      col.push(shade, shade, shade);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  return g;
}

/** Leaves sway with the wind: more at the top of the crown, each tree on its own beat. */
function swaying(m: MeshStandardMaterial, height: number): MeshStandardMaterial {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime: AIR.uTime, uLight: AIR.uLight, uLightColor: AIR.uLightColor, ...SEE_THROUGH });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec3 vFromEye;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n{ vec4 at = vec4( transformed, 1.0 );\n#ifdef USE_INSTANCING\nat = instanceMatrix * at;\n#endif\nvFromEye = ( modelMatrix * at ).xyz - cameraPosition; }')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          vec3 base = vec3( 0.0 );
          #ifdef USE_INSTANCING
            base = instanceMatrix[3].xyz;
          #endif
          float k = clamp( position.y / ${height.toFixed(1)}, 0.0, 1.0 );
          float ph = base.x * 0.37 + base.z * 0.23;
          float gust = 0.6 + 0.4 * sin( uTime * 0.31 + base.x * 0.02 );
          transformed.x += ( sin( uTime * 1.1 + ph ) * 0.07 + sin( uTime * 2.9 + ph * 3.0 + position.y ) * 0.025 ) * k * k * gust;
          transformed.z += ( cos( uTime * 0.9 + ph ) * 0.05 + sin( uTime * 3.4 + position.x ) * 0.02 ) * k * k * gust;
        }`);
    // Both sides of a card keep the crown's outward normal, so the crown shades as one mass
    // instead of a speckle of lit fronts and dark backs. Trunks are single-sided and unaffected.
    s.fragmentShader = s.fragmentShader
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        #ifdef DOUBLE_SIDED
        normal *= faceDirection;
        // Each leaf-sized patch of the card tilts its own way, so light breaks up into leaves
        // instead of lying flat across the card.
        {
          vec2 cell = floor( vMapUv * 24.0 );
          vec3 jitter = fract( sin( vec3( dot( cell, vec2( 12.99, 78.23 ) ), dot( cell, vec2( 39.35, 11.13 ) ), dot( cell, vec2( 73.15, 52.41 ) ) ) ) * 43758.55 ) - 0.5;
          normal = normalize( normal + jitter * 0.5 );
        }
        #endif`)
      .replace('#include <common>', `#include <common>\nuniform vec3 uLight, uLightColor;\nvarying vec3 vFromEye;\n${SEE_THROUGH_GLSL}`)
      // Smaller mip levels average the leaves' alpha toward the gaps and crowns go bald far away:
      // raise alpha with the mip level so a far crown keeps its fullness.
      // Leaves round the lens and across the line to Noor's head thin away, so standing under a
      // crown or walking an orchard row never fills the picture with dark leaves.
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        #ifdef DOUBLE_SIDED
        if ( seeFade( cameraPosition + vFromEye, 1.4, 2.6, 1.25 ) > seeDither() ) discard;
        #endif`)
      .replace('#include <alphatest_fragment>', `#ifdef USE_MAP
        {
          vec2 texel = vMapUv * 1024.0;
          float lod = max( 0.5 * log2( max( dot( dFdx( texel ), dFdx( texel ) ), dot( dFdy( texel ), dFdy( texel ) ) ) ), 0.0 );
          diffuseColor.a *= 1.0 + lod * 0.32;
        }
        #endif
        #include <alphatest_fragment>`)
      // Leaves between the eye and a low sun glow with the light coming through them.
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        #ifdef DOUBLE_SIDED
        totalEmissiveRadiance += diffuseColor.rgb * uLightColor * pow( max( dot( normalize( vFromEye ), uLight ), 0.0 ), 4.0 ) * 0.25;
        #endif`);
  };
  m.customProgramCacheKey = () => `tree-sway-6-${height}`;
  return m;
}

/** Bark right in front of the lens thins away instead of filling the picture with brown. */
function nearFade(m: MeshStandardMaterial): MeshStandardMaterial {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, SEE_THROUGH);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSeeAt;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n{ vec4 at = vec4( transformed, 1.0 );\n#ifdef USE_INSTANCING\nat = instanceMatrix * at;\n#endif\nvSeeAt = ( modelMatrix * at ).xyz; }');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vSeeAt;\n${SEE_THROUGH_GLSL}`)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif ( seeFade( vSeeAt, 0.6, 1.4, 0.001 ) > seeDither() ) discard;');
  };
  m.customProgramCacheKey = () => 'bark-near-1';
  return m;
}

/**
 * Every tree, drawn as instanced trunks and crowns per kind: one set near the town that casts
 * shadows, one for the woods beyond that never come within the shadow's reach.
 */
export function forest(scene: Scene, spots: TreeSpot[], near: (x: number, z: number) => boolean): void {
  const r = seeded(77);
  const bark = nearFade(new MeshStandardMaterial({ name: 'bark', map: barkTexture(false), color: 0xb0a698, roughness: 0.95, envMapIntensity: 0.5 }));
  const birchBark = nearFade(new MeshStandardMaterial({ name: 'birch bark', map: barkTexture(true), color: 0xf0ece4, roughness: 0.85, envMapIntensity: 0.2 }));
  const textures = { plain: leafTexture(false), fruit: leafTexture(true) };
  const m = new Matrix4();
  const q = new Quaternion();
  const tint = new Color();
  const sets = (Object.keys(SHAPES) as TreeKind[]).flatMap((kind) => [true, false].map((shade) => ({ kind, shade, list: spots.filter((s) => s.kind === kind && near(s.x, s.z) === shade) })));
  const leafMaterials = new Map<TreeKind, MeshStandardMaterial>();
  for (const { kind, shade, list } of sets) {
    if (!list.length) continue;
    const s = SHAPES[kind];
    const leaves = leafMaterials.get(kind) ?? swaying(new MeshStandardMaterial({
      name: `leaves ${kind}`, map: s.fruit ? textures.fruit : textures.plain, color: s.leaf, vertexColors: true, alphaTest: 0.5, side: DoubleSide,
      roughness: 0.95, envMapIntensity: 0.16,
    }), s.height);
    leafMaterials.set(kind, leaves);
    const wood = new InstancedMesh(trunk(kind, r), kind === 'birch' ? birchBark : bark, list.length);
    const crowns = new InstancedMesh(crown(kind, r), leaves, list.length);
    list.forEach((t, i) => {
      m.compose(new Vector3(t.x, t.y - 0.05, t.z), q.setFromAxisAngle(new Vector3(0, 1, 0), t.yaw), new Vector3(t.scale, t.scale * (0.92 + r() * 0.16), t.scale));
      wood.setMatrixAt(i, m);
      crowns.setMatrixAt(i, m);
      tint.setHSL(0.24 + (r() - 0.5) * 0.05, 0.9, 0.5 + (r() - 0.5) * 0.12);
      crowns.setColorAt(i, tint.setRGB(0.85 + r() * 0.3, 0.88 + r() * 0.22, 0.8 + r() * 0.2));
    });
    for (const mesh of [wood, crowns]) {
      mesh.castShadow = shade;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      mesh.name = `${kind} trees`;
      scene.add(mesh);
    }
  }
}

/** Trunk radius at the foot, for blockers. */
export const trunkRadius = (kind: TreeKind, scale: number): number => SHAPES[kind].trunk * scale + 0.08;
