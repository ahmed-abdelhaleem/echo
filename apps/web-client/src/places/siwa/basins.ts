import { Color, MeshStandardMaterial, Vector3, Vector4 } from 'three';
import type { OpenBuild } from '../../open/build';
import { patch } from '../../open/patch';
import type { PlantSpot } from '../../open/plants';
import { BASINS } from './plan';

/**
 * Water let into the palm basins: a thin silty sheet over dark wet earth that moves (small
 * ripples running away from the inlet), and mirrors what stands over it, the sky and the palm
 * trunks and crowns round it. The mirror is worked out in the shader: the look is reflected off
 * the rippled surface and tested against the trunks near the basins (upright cylinders with a
 * round crown), else it shows the sky's colour for that height. No second camera is needed.
 * Where the sheet is shallow, at the edges, it is only wet mud.
 */

/** Trunks the mirror can show: x, z, radius, height. */
const TRUNKS = 24;

export interface BasinWater {
  material: MeshStandardMaterial;
  /** Palms that stand over the basins (nearest first is not needed; up to 24 are kept). */
  trunks(spots: readonly PlantSpot[]): void;
  /** The sky the water mirrors: at the zenith and at the horizon (as the stretch's look has them). */
  sky(zenith: number, horizon: number, strength: number): void;
  update(now: number): void;
}

export function basinWater(b: OpenBuild): BasinWater {
  const uniforms = {
    uBTime: { value: 0 },
    uBZenith: { value: new Color(0x3572c4) },
    uBHorizon: { value: new Color(0xe6e2d6) },
    uBSky: { value: 1 },
    uBTrunks: { value: Array.from({ length: TRUNKS }, () => new Vector4(0, 0, 0, 0)) },
    uBRects: { value: BASINS.map((q) => new Vector4(q.x0, q.z0, q.x1, q.z1)) },
  };
  const base = new MeshStandardMaterial({ color: 0x2c2a1c, roughness: 0.35, metalness: 0, envMapIntensity: 0.0 });
  base.name = 'siwa-basin-base';
  const m = patch(base, 'siwa-basin-water', `t${TRUNKS}r${BASINS.length}e2`, (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBWorld;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvBWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vBWorld;
uniform float uBTime;
uniform vec3 uBZenith;
uniform vec3 uBHorizon;
uniform float uBSky;
uniform vec4 uBTrunks[${TRUNKS}];
uniform vec4 uBRects[${BASINS.length}];
float bHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float bNoise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(bHash(i), bHash(i + vec2(1, 0)), f.x), mix(bHash(i + vec2(0, 1)), bHash(i + vec2(1, 1)), f.x), f.y); }
float bWave(vec2 p) {
  // Small ripples drifting east, away from the ditch's inlet, and a slower cross swell.
  return bNoise(p * 3.1 - vec2(uBTime * 0.55, uBTime * 0.12)) * 0.6 + bNoise(p * 7.3 + vec2(-uBTime * 0.9, uBTime * 0.4)) * 0.4;
}
vec3 bSky(vec3 r) {
  float h = clamp(r.y, 0.0, 1.0);
  return mix(uBHorizon, uBZenith, pow(h, 0.55)) * uBSky;
}`)
      .replace('#include <opaque_fragment>', `{
  vec2 p = vBWorld.xz;
  // How far in from its basin's edge: the outline is ragged, and the last hand of it is wet mud.
  float inside = -1.0;
  for (int i = 0; i < ${BASINS.length}; i++) {
    vec4 q = uBRects[i];
    inside = max(inside, min(min(p.x - q.x, q.z - p.x), min(p.y - q.y, q.w - p.y)));
  }
  float edge = inside - 0.35 - bNoise(p * 1.7) * 0.6 - bNoise(p * 5.0) * 0.18;
  if (edge < 0.0) discard;
  float open = smoothstep(0.0, 0.45, edge);
  float e = 0.04;
  float w0 = bWave(p);
  vec3 n = normalize(vec3(-(bWave(p + vec2(e, 0.0)) - w0) / e * 0.035, 1.0, -(bWave(p + vec2(0.0, e)) - w0) / e * 0.035));
  vec3 v = normalize(cameraPosition - vBWorld);
  vec3 r = reflect(-v, n);
  r.y = max(r.y, 0.02);
  vec3 mirrored = bSky(r) * vec3(0.82, 0.8, 0.7);
  // Trunks and crowns standing over the water, nearest hit wins.
  float best = 1e9;
  for (int i = 0; i < ${TRUNKS}; i++) {
    vec4 t = uBTrunks[i];
    if (t.z <= 0.0) continue;
    vec2 o = p - t.xy;
    vec2 d = normalize(r.xz);
    float k = length(r.xz);
    float bq = dot(o, d);
    float c = dot(o, o) - t.z * t.z;
    float disc = bq * bq - c;
    if (disc > 0.0) {
      float s = -bq - sqrt(disc);
      if (s > 0.0) {
        float y = (s / max(k, 1e-3)) * r.y;
        if (y < t.w && s < best) {
          best = s;
          vec2 hit = o + d * s;
          float lit = 0.55 + 0.45 * dot(normalize(hit), normalize(vec2(0.8, 0.5)));
          float rings = 0.85 + 0.15 * sin(y * 9.0);
          mirrored = vec3(0.16, 0.13, 0.1) * lit * rings * uBSky * 1.6;
        }
      }
    }
    // The crown: a flattened ball at the top of the trunk.
    vec3 oc = vec3(o.x, vBWorld.y - t.w - 0.6, o.y);
    vec3 rd = r;
    vec3 sc = vec3(1.0, 2.2, 1.0);
    vec3 o2 = oc * sc / 3.4;
    vec3 d2 = normalize(rd * sc);
    float b2 = dot(o2, d2);
    float c2 = dot(o2, o2) - 1.0;
    float h2 = b2 * b2 - c2;
    if (h2 > 0.0) {
      float s2 = -b2 - sqrt(h2);
      if (s2 > 0.0) {
        float dist = s2 * 3.4;
        if (dist < best) { best = dist; mirrored = mix(vec3(0.12, 0.16, 0.08), vec3(0.22, 0.26, 0.13), bNoise(p * 2.0 + r.xz * 4.0)) * uBSky * 1.4; }
      }
    }
  }
  float cosv = clamp(dot(v, n), 0.0, 1.0);
  float fres = 0.04 + 0.96 * pow(1.0 - cosv, 5.0);
  fres = clamp(0.12 + fres * 0.7, 0.0, 0.6) * open;
  outgoingLight = mix(outgoingLight * (1.25 - 0.4 * open), mirrored, fres);
}
#include <opaque_fragment>`);
  });
  m.name = 'siwa-basin-water';
  base.dispose();
  b.own.add(m);
  return {
    material: m,
    trunks: (spots) => {
      const near = spots.filter((s) => (s.kind === 'date-palm' || s.kind === 'olive' || s.kind === 'doum-palm') && BASINS.some((q) => s.x > q.x0 - 6 && s.x < q.x1 + 6 && s.z > q.z0 - 6 && s.z < q.z1 + 6));
      const mid = new Vector3((BASINS[0].x0 + BASINS[BASINS.length - 1].x1) / 2, 0, 41);
      near.sort((a, c) => Math.hypot(a.x - mid.x, a.z - mid.z) - Math.hypot(c.x - mid.x, c.z - mid.z) || a.x - c.x);
      near.slice(0, TRUNKS).forEach((s, i) => {
        const sc = s.scale ?? 1;
        const palm = s.kind !== 'olive';
        uniforms.uBTrunks.value[i].set(s.x, s.z, (palm ? 0.24 : 0.2) * sc, (palm ? 10 : 2.2) * sc);
      });
    },
    sky: (zenith, horizon, strength) => {
      uniforms.uBZenith.value.set(zenith);
      uniforms.uBHorizon.value.set(horizon);
      uniforms.uBSky.value = strength;
    },
    update: (now) => { uniforms.uBTime.value = now; },
  };
}
