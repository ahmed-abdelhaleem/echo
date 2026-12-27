import {
  AdditiveBlending, BufferGeometry, Color, DirectionalLight, Float32BufferAttribute, FogExp2, HemisphereLight, Points, ShaderMaterial, Vector3,
} from 'three';
import type { Rect } from '../open/types';
import type { Hour } from '../play/beats';
import { SHADOW_ONLY } from '../render/layers';
import type { Lamp, Sky, TownBuild } from './town-build';
import { AIR, dome, FOG_GLSL, setAir, type HourLook } from './town-sky-dome';
import { LAMPS, lampLitAll, loadLamps } from './town-sky-lamps';

/**
 * What one place's sky is made of. `K` names its lights: Harbor's three hours, or a new
 * place's beat ids. Everything is required but the shadow's reach: nothing here falls back
 * to another place's sky.
 */
export interface SkyOptions<K extends string> {
  looks: Record<K, HourLook>;
  /** How strongly the lamps light the place, and how wet the ground shines. */
  lamplight: Record<K, { on: number; wet: number }>;
  /** Strength of the halo drawn at every lamp, 0 by day. */
  glow: Record<K, number>;
  /** The closed slot each key stands for: glowing surfaces and tints stay keyed by `Hour`. */
  slot: Record<K, Hour>;
  /** Where lamps are gathered into the grid that lights the ground. */
  area: Rect;
  /** Where the picture for reflections is taken from. */
  eye: [number, number, number];
  /** Half the side of the square the sun's shadow covers, metres; 56 if left out. */
  shadowReach?: number;
}

/** Shadow map side, and how many frames each shadow picture serves, by quality. */
const SHADOW = { high: { map: 4096, every: 2 }, medium: { map: 2048, every: 3 }, low: { map: 2048, every: 4 } } as const;
/**
 * The same for a new open place, whose shadow is fitted to the view (see `fit` below): a quarter
 * of the picture (32 MB of the place's 420 against 128) draws edges as fine as Harbor's square
 * did at 4096, and finer along a low sun.
 */
const SHADOW_FITTED = { high: { map: 2048, every: 2 }, medium: { map: 2048, every: 3 }, low: { map: 1024, every: 4 } } as const;
/** Fitted shadows: the share of `shadowReach` the lit disc's radius is; how far over the highest ground things still take a shadow; the step heights are counted in, metres. */
const FIT = { reach: 0.8, above: 32, below: 1.5, step: 4, radius: 1.8, bias: 1.6 } as const;

const up = new Vector3(0, 1, 0);
const u = new Vector3();
const v = new Vector3();
const centre = new Vector3();
const ahead = new Vector3();

/** The sky, the sun or moon, the mist and every lamp, for each light of the place. Starts in the first of `o.looks`. */
export function sky<K extends string>(c: TownBuild, o: SkyOptions<K>): Sky<K> {
  const REACH = o.shadowReach ?? 56;
  const keys = Object.keys(o.looks) as K[];
  const { scene } = c;
  const fog = scene.fog instanceof FogExp2 ? scene.fog : (scene.fog = new FogExp2(0, 0.002));
  const ball = dome();
  scene.add(ball);

  // One light casts every outdoor shadow. Its square follows the player, a little ahead of
  // where the camera looks, and moves in whole shadow texels so edges never crawl.
  const sun = new DirectionalLight(0xffffff, 1);
  sun.castShadow = true;
  // A new open place (its build carries a plan) has its shadow fitted to the view. Harbor's is as it always was.
  const plan = (c as { plan?: { ground(x: number, z: number): number } }).plan ?? null;
  const fitted = plan !== null && !(import.meta.env?.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).get('shadows') === 'old');
  const SIZES = fitted ? SHADOW_FITTED : SHADOW;
  let map: number = SIZES.high.map;
  sun.shadow.mapSize.set(map, map);
  Object.assign(sun.shadow.camera, { left: -REACH, right: REACH, top: REACH, bottom: -REACH, near: 1, far: 520 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.035;
  // A softer edge: the saw teeth of a texel stretched along a low sun's light blend into a penumbra.
  if (fitted) sun.shadow.radius = FIT.radius;
  /** The fitted box's lower and upper edge across the light, as last set; NaN before the first. */
  const box = { bottom: NaN, top: NaN, map: 0 };
  sun.shadow.camera.layers.enable(SHADOW_ONLY);
  scene.add(sun, sun.target);
  const fill = new HemisphereLight(0xffffff, 0x000000, 1);
  scene.add(fill);
  // From over the camera's shoulder onto whatever it looks at: a back turned to the low sun
  // still reads as a person, like the bounce board on a film set. No shadows, so it is cheap.
  const board = new DirectionalLight(0xffffff, 0);
  scene.add(board, board.target);

  // Lamps light the town through every material's shader (town-sky-lamps), never with real
  // lights. The strength is only set while the town itself is drawn: materials shared with
  // other places see it off there.
  let lamplight = o.lamplight[keys[0]];
  // The sun's shadow is drawn every second frame only: a person's shadow a frame late is
  // invisible, the millisecond saved is not. Shading keeps the matrix of the picture it uses.
  const shadows = c.stage.renderer.shadowMap;
  let tick = 0;
  scene.onBeforeRender = () => { LAMPS.uLampOn.value = lamplight.on; LAMPS.uLampWet.value = lamplight.wet; shadows.autoUpdate = false; };
  scene.onAfterRender = () => { LAMPS.uLampOn.value = 0; shadows.autoUpdate = true; };

  const glow = glowSprites(c.lamps);
  scene.add(glow.points);

  let key: K = keys[0];
  let warm = false;
  let graded = false;
  const dir = new Vector3();

  const set = (k: K): void => {
    key = k;
    const h = o.slot[k];
    const look = o.looks[k];
    setAir(look);
    // The place's own grade for this light, or none (looks without one leave the picture alone).
    if (look.grade || graded) c.stage.grade(scene, look.grade ?? null);
    graded = !!look.grade;
    dir.set(...look.light).normalize();
    sun.color.set(look.lightColor);
    sun.intensity = look.lightPower;
    fill.color.set(look.sky);
    fill.groundColor.set(look.ground);
    fill.intensity = look.fill;
    board.color.set(look.camColor);
    board.intensity = look.camFill;
    fog.color.set(look.fog);
    fog.density = look.fogDensity;
    lamplight = o.lamplight[k];
    glow.material.uniforms.uStrength.value = o.glow[k];
    for (const g of c.glows) g.material.emissiveIntensity = g[h];
    const sky = { horizon: AIR.uHorizon.value, zenith: AIR.uZenith.value, sun: AIR.uLightColor.value };
    for (const t of c.tints) t.apply(h, sky);
    // Reflections are taken once per light, from above the middle of the place. Stage owns the
    // picture and frees the one before.
    ball.position.set(...o.eye);
    // A new open place is not complete the first time (no lamp lights anything yet, the stories
    // have not added theirs): a picture taken now compiled every program once in a form never
    // drawn again, 1.4 s of loading. It gets a black stand-in of the same size, and its first
    // picture in `update`, when the place is whole. Harbor takes its picture here, as always.
    if (plan !== null && !warm) c.stage.blankSky(scene);
    else c.stage.sky(scene, o.eye, 600);
    // A new hour can bring new programs; the town is only warmed here once it is complete.
    if (warm) c.stage.warm(scene);
  };

  const update = (_dt: number, now: number, camera: Vector3, focus: Vector3): void => {
    // The first update comes while loading, after the stories have added theirs: everything goes
    // to the GPU now rather than when it first comes into view.
    if (!warm) {
      warm = true;
      loadLamps(c.lamps, o.area);
      lampLitAll(scene);
      shadows.needsUpdate = true;
      if (plan !== null) c.stage.sky(scene, o.eye, 600);
      c.stage.warm(scene);
    }
    const q = SIZES[c.stage.quality];
    if (q.map !== map) {
      map = q.map;
      sun.shadow.mapSize.set(map, map);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      tick = 0;
    }
    if (tick++ % q.every === 0) shadows.needsUpdate = true;
    AIR.uTime.value = now;
    ball.position.copy(camera);
    c.stage.renderer.toneMappingExposure = o.looks[key].exposure * (o.looks[key].grade?.exposure ?? 1);

    ahead.set(focus.x - camera.x, 0, focus.z - camera.z);
    if (ahead.lengthSq() > 1e-4) ahead.normalize();
    u.crossVectors(up, dir).normalize();
    v.crossVectors(dir, u);
    if (fitted) fit(camera, focus);
    else {
      centre.copy(focus).addScaledVector(ahead, REACH * 0.4);
      const texel = (2 * REACH) / map;
      const a = centre.dot(u);
      const b = centre.dot(v);
      centre.addScaledVector(u, Math.round(a / texel) * texel - a).addScaledVector(v, Math.round(b / texel) * texel - b);
    }
    sun.target.position.copy(centre);
    sun.position.copy(centre).addScaledVector(dir, 260);
    sun.target.updateMatrixWorld();
    board.target.position.copy(focus);
    board.position.set(camera.x, camera.y + 2.5, camera.z);
    board.target.updateMatrixWorld();
  };

  /**
   * The shadow's box fitted to what the camera sees, for the new open places.
   *
   * Harbor's square is 2 x reach on a side round a point ahead of the player, most of it behind
   * the camera or off to the sides, and as tall across the light as it is wide. Here the box
   * covers a disc of ground in front of the camera (the camera on its near edge, so everything
   * in view out to 1.85 radii is inside) and, across the light, only what that disc and the
   * things standing on it span: with the sun low that is a thin slice, so the picture's rows go
   * where the stretched edges are. A caster and the spot its shadow falls on lie on one ray of
   * light, so nothing that shades the disc can be outside the box, however far toward the sun.
   * The box moves in whole texels both ways and changes its height only in steps, so edges
   * never crawl; the bias follows the texel.
   */
  const fit = (camera: Vector3, focus: Vector3): void => {
    const R = REACH * FIT.reach;
    centre.set(camera.x + ahead.x * R * 0.85, 0, camera.z + ahead.z * R * 0.85);
    // The ground under the disc, and whatever stands on it up to a roof's height, takes the shadow.
    let low = focus.y;
    let high = focus.y;
    for (let i = 0; i < 17; i++) {
      const r = i === 0 ? 0 : i < 9 ? R * 0.5 : R;
      const a = i * (Math.PI / 4);
      const y = plan!.ground(centre.x + Math.sin(a) * r, centre.z + Math.cos(a) * r);
      if (y < low) low = y;
      if (y > high) high = y;
    }
    low = Math.floor((low - FIT.below) / FIT.step) * FIT.step;
    high = Math.ceil((high + FIT.above) / FIT.step) * FIT.step;
    const sinE = Math.sqrt(Math.max(1 - v.y * v.y, 0));
    const bottom = -R * sinE + low * v.y;
    const top = R * sinE + high * v.y;
    const cam = sun.shadow.camera;
    if (bottom !== box.bottom || top !== box.top || map !== box.map) {
      box.bottom = bottom;
      box.top = top;
      box.map = map;
      Object.assign(cam, { left: -R, right: R, bottom, top });
      cam.updateProjectionMatrix();
      const texel = Math.max((2 * R) / map, (top - bottom) / map);
      sun.shadow.normalBias = Math.max(0.035, texel * FIT.bias);
      shadows.needsUpdate = true;
      tick = 1;
    }
    const tu = (2 * R) / map;
    const tv = (top - bottom) / map;
    const a = centre.dot(u);
    const b = centre.dot(v);
    centre.addScaledVector(u, Math.round(a / tu) * tu - a).addScaledVector(v, Math.round(b / tv) * tv - b);
  };

  /** Everything the sky made that the scene sweep cannot reach, and the hooks it put on the scene. */
  const dispose = (): void => {
    scene.onBeforeRender = () => {};
    scene.onAfterRender = () => {};
    LAMPS.uLampOn.value = 0;
    shadows.autoUpdate = true;
    sun.dispose();
    board.dispose();
    glow.points.geometry.dispose();
    glow.material.dispose();
    ball.geometry.dispose();
    (ball.material as ShaderMaterial).dispose();
    scene.remove(ball, glow.points, sun, sun.target, fill, board, board.target);
    c.stage.disposeSky(scene);
  };

  set(keys[0]);
  return { set, update, dispose };
}

/**
 * A soft halo at every lamp, all in one draw. Sizes are in metres so near lamps bloom
 * and far ones are points of light through the mist.
 */
function glowSprites(lamps: Lamp[]): { points: Points; material: ShaderMaterial } {
  const g = new BufferGeometry();
  const material = new ShaderMaterial({
    uniforms: { ...AIR, uStrength: { value: 0 }, uScale: { value: 900 } },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    fog: false,
    vertexShader: /* glsl */ `
      attribute vec3 tone;
      attribute float size;
      uniform float uScale;
      varying vec3 vTone;
      varying float vDepth;
      void main() {
        vec4 mv = modelViewMatrix * vec4( position, 1.0 );
        vDepth = -mv.z;
        vTone = tone;
        gl_PointSize = clamp( size * uScale / vDepth, 2.0, 220.0 );
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uFog;
      uniform float uFogDensity, uStrength;
      varying vec3 vTone;
      varying float vDepth;
      ${FOG_GLSL}
      void main() {
        float r = length( gl_PointCoord - 0.5 ) * 2.0;
        float k = exp( -r * r * 5.0 ) * 0.85 + exp( -r * 22.0 ) * 0.9;
        k *= smoothstep( 1.0, 0.7, r );
        // Mist both hides far lamps and spreads them, so fade them more gently than the fog.
        float f = fogAmount( vDepth, uFogDensity * 0.6 );
        gl_FragColor = vec4( vTone * k * uStrength * ( 1.0 - f ), 1.0 );
      }`,
  });
  const points = new Points(g, material);
  points.frustumCulled = false;
  points.name = 'lamp glow';
  let count = -1;
  // Lamps are added by every part of the town; collect them on first draw.
  points.onBeforeRender = () => {
    if (count === lamps.length) return;
    count = lamps.length;
    const pos: number[] = [];
    const tone: number[] = [];
    const size: number[] = [];
    const t = new Color();
    for (const l of lamps) {
      if (l.glow === false) continue;
      pos.push(l.at.x, l.at.y, l.at.z);
      t.set(l.color).multiplyScalar(0.9);
      tone.push(t.r, t.g, t.b);
      size.push(Math.min(0.25 + Math.sqrt(l.power) * 0.09, 1.2));
    }
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('tone', new Float32BufferAttribute(tone, 3));
    g.setAttribute('size', new Float32BufferAttribute(size, 1));
  };
  return { points, material };
}
