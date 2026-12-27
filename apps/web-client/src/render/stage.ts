import {
  Color, CubeCamera, HalfFloatType, NoToneMapping, PCFShadowMap, PerspectiveCamera, PMREMGenerator, Scene,
  ShaderChunk, Texture, Vector2, Vector3, WebGLCubeRenderTarget, WebGLRenderer, WebGLRenderTarget, type Material, type Object3D,
} from 'three';
import { LightProbeGridWebGL } from 'three/examples/jsm/lighting/LightProbeGridWebGL.js';
// @ts-expect-error n8ao ships no types
import { N8AOPostPass } from 'n8ao';
import {
  BloomEffect, BrightnessContrastEffect, DepthOfFieldEffect, EffectComposer, EffectPass, HueSaturationEffect, NoiseEffect, BlendFunction, RenderPass, SMAAEffect,
  SMAAPreset, ToneMappingEffect, ToneMappingMode, VignetteEffect,
} from 'postprocessing';

import { GradeEffect, type Grade } from './grade';
import { pixelRatio, type Quality } from './pixels';
import { updateSeen } from './seen';

export type { Grade, Quality };

// Baked probes already carry the room's bounced light. The environment map is only
// for reflections, otherwise every surface would be lit twice.
ShaderChunk.lights_fragment_maps = ShaderChunk.lights_fragment_maps.replace('iblIrradiance += getIBLIrradiance( geometryNormal );', '');


export interface Look {
  exposure: number;
  bloom: number;
  saturation: number;
  contrast: number;
  vignette: number;
}

export interface Bounce {
  min: [number, number, number];
  max: [number, number, number];
  probes: [number, number, number];
  bounces: number;
  /** Where the reflection picture is taken. */
  eye: [number, number, number];
  intensity?: number;
}

const DEFAULT_LOOK: Look = { exposure: 1, bloom: 0.5, saturation: 0, contrast: 0, vignette: 0.45 };

/** Renderer, bounced light and the final picture. */
export class Stage {
  readonly renderer: WebGLRenderer;
  readonly camera = new PerspectiveCamera(48, 1, 0.05, 120);
  scene = new Scene();
  quality: Quality = 'high';
  private composer: EffectComposer | null = null;
  private tone!: ToneMappingEffect;
  private bloom!: BloomEffect;
  private vignette!: VignetteEffect;
  private hue!: HueSaturationEffect;
  private contrast!: BrightnessContrastEffect;
  private dof!: DepthOfFieldEffect;
  private dofPass!: EffectPass;
  private look = DEFAULT_LOOK;
  private readonly focusAt = new Vector3();
  private blur = 0;
  /**
   * The reflection picture of each scene. The texture handed to `scene.environment` lives in
   * this render target, and disposing the texture alone does not free the target: without
   * this, every change of hour would leave a framebuffer behind.
   */
  private readonly skies = new WeakMap<Scene, WebGLRenderTarget>();
  /** A place's own grading of its picture (render/grade.ts), by scene. A scene without one is drawn exactly as before. */
  private readonly grades = new WeakMap<Scene, Grade>();
  private graded: GradeEffect | null = null;

  constructor(host: HTMLElement) {
    this.renderer = new WebGLRenderer({ powerPreference: 'high-performance', antialias: false, stencil: false, depth: false });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.toneMapping = NoToneMapping;
    host.append(this.renderer.domElement);
    addEventListener('resize', () => this.resize());
  }

  setQuality(q: Quality): void {
    this.quality = q;
    this.build();
  }

  /** Show another scene. */
  show(scene: Scene, look: Partial<Look>, far = 120): void {
    alive(scene);
    this.scene = scene;
    // A town needs to see far; pushing the near plane out keeps depth precise.
    this.camera.near = far > 200 ? 0.12 : 0.05;
    this.camera.far = far;
    this.look = { ...DEFAULT_LOOK, ...look };
    this.build();
  }

  private build(): void {
    this.retire();
    const high = this.quality === 'high';
    const low = this.quality === 'low';
    const composer = new EffectComposer(this.renderer, { frameBufferType: HalfFloatType, multisampling: 0 });
    composer.addPass(new RenderPass(this.scene, this.camera));
    if (!low) {
      const ao = new N8AOPostPass(this.scene, this.camera, innerWidth, innerHeight);
      Object.assign(ao.configuration, {
        aoRadius: 0.55, distanceFalloff: 0.6, intensity: 1.9, gammaCorrection: false, halfRes: true, aoSamples: high ? 12 : 8, denoiseSamples: high ? 5 : 4, denoiseRadius: 9,
        color: new Color(0x05060a),
      });
      // Open places: a second pass over the transparent things only to keep shade off glass
      // cost the town 2.5 ms a frame at 1080p, and out of doors nobody sees the difference.
      if (this.camera.far > 200) ao.configuration.transparencyAware = false;
      composer.addPass(ao);
    }
    this.dof = new DepthOfFieldEffect(this.camera, { focusDistance: 0.5, focusRange: 0.35, bokehScale: 0, resolutionScale: high ? 1 : 0.6 });
    this.dofPass = new EffectPass(this.camera, this.dof);
    this.dofPass.enabled = false;
    if (!low) composer.addPass(this.dofPass);
    this.bloom = new BloomEffect({ intensity: this.look.bloom, luminanceThreshold: 1.1, luminanceSmoothing: 0.5, mipmapBlur: true, radius: 0.72 });
    this.tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
    this.renderer.toneMappingExposure = this.look.exposure;
    this.hue = new HueSaturationEffect({ saturation: this.look.saturation });
    this.contrast = new BrightnessContrastEffect({ contrast: this.look.contrast });
    this.vignette = new VignetteEffect({ darkness: this.look.vignette, offset: 0.28 });
    const grain = new NoiseEffect({ blendFunction: BlendFunction.SOFT_LIGHT, premultiply: false });
    grain.blendMode.opacity.value = 0.09;
    composer.addPass(new EffectPass(this.camera, new SMAAEffect({ preset: low ? SMAAPreset.LOW : SMAAPreset.HIGH })));
    // A place's grade comes straight after the tone curve; a scene without one gets the pass it always had.
    const grade = this.grades.get(this.scene);
    this.graded = grade ? new GradeEffect(grade) : null;
    composer.addPass(new EffectPass(this.camera, this.bloom, this.tone, ...(this.graded ? [this.graded] : []), this.hue, this.contrast, this.vignette, grain));
    this.composer = composer;
    this.resize();
  }

  /**
   * Free the picture's passes before new ones are made. The composer frees what it knows to
   * be a render target, a material or a texture on each pass; the shade pass also keeps its
   * work in helpers of its own (a depth atlas, full-screen quads), which the composer cannot
   * see: left alone, every change of scene or quality left one texture and a few programs behind.
   */
  private retire(): void {
    const composer = this.composer;
    if (!composer) return;
    for (const pass of composer.passes) freeHelpers(pass);
    // At "Fast" the blur pass is made but not added, so the composer would not reach it.
    if (!composer.passes.includes(this.dofPass)) this.dofPass.dispose();
    composer.dispose();
    this.composer = null;
  }

  /**
   * Grade a scene's finished picture (contrast, colour, warm and cool balance), or pass null to
   * take the grade away. May be called before or after the scene is shown, and again at every
   * change of light. `exposure` is the sky's to apply (it sets the exposure every frame).
   */
  grade(scene: Scene, g: Grade | null): void {
    if (g) this.grades.set(scene, g); else this.grades.delete(scene);
    if (scene !== this.scene || !this.composer) return;
    if (g && this.graded) this.graded.set(g);
    else if (!!g !== !!this.graded) this.build();
  }

  /** Softly blur what is not being looked at. Pass 0 to turn it off. */
  setFocus(at: Vector3 | null, amount: number): void {
    this.blur = amount;
    if (at) this.focusAt.copy(at);
  }

  resize(): void {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(pixelRatio(this.quality, innerWidth, innerHeight, devicePixelRatio));
    this.renderer.setSize(innerWidth, innerHeight);
    this.composer?.setSize(innerWidth, innerHeight);
  }

  render(dt: number): void {
    if (!this.composer) return;
    const on = this.blur > 0.02 && this.quality !== 'low';
    this.dofPass.enabled = on;
    if (on) {
      this.dof.bokehScale = this.blur * 3.2;
      this.dof.cocMaterial.worldFocusDistance = this.camera.position.distanceTo(this.focusAt);
      this.dof.cocMaterial.worldFocusRange = 0.55;
    }
    // Matrices once per frame, and only where something can be seen: three would walk every
    // hidden person's skeleton too, on every pass of the composer that draws the scene.
    const scene = this.scene;
    const auto = scene.matrixWorldAutoUpdate;
    if (auto) {
      updateSeen(scene, false);
      scene.matrixWorldAutoUpdate = false;
    }
    try {
      this.composer.render(dt);
    } finally {
      scene.matrixWorldAutoUpdate = auto;
    }
  }

  /**
   * Upload every texture and geometry of a scene and compile what it needs, behind the loading
   * screen: otherwise each first appears on the frame it first comes into view, and a town
   * turning a corner stalls for a tenth of a second. One draw of everything, culling off.
   */
  warm(scene: Scene): void {
    alive(scene);
    const r = this.renderer;
    const culled: Object3D[] = [];
    const seen = new Set<Material>();
    scene.traverse((o) => {
      if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; }
      const m = (o as { material?: Material | Material[] }).material;
      for (const one of Array.isArray(m) ? m : m ? [m] : []) {
        if (seen.has(one)) continue;
        seen.add(one);
        const uniforms = (one as { uniforms?: Record<string, { value: unknown }> }).uniforms ?? {};
        for (const v of [...Object.values(one), ...Object.values(uniforms).map((u) => u?.value)]) {
          if (v instanceof Texture && !(v as { isRenderTargetTexture?: boolean }).isRenderTargetTexture) r.initTexture(v);
        }
      }
    });
    const target = new WebGLRenderTarget(64, 64, { type: HalfFloatType });
    const before = r.getRenderTarget();
    r.setRenderTarget(target);
    r.render(scene, this.camera);
    r.setRenderTarget(before);
    target.dispose();
    for (const o of culled) o.frustumCulled = true;
  }

  /**
   * Bake bounced light into a grid of probes and take the reflection picture.
   * Yields between slices so the loading screen keeps moving.
   */
  async light(scene: Scene, spec: Bounce, progress: (p: number) => void): Promise<LightProbeGridWebGL> {
    const [w, h, d] = [0, 1, 2].map((i) => spec.max[i] - spec.min[i]);
    const grid = new LightProbeGridWebGL(w, h, d, ...spec.probes);
    grid.position.set(spec.min[0] + w / 2, spec.min[1] + h / 2, spec.min[2] + d / 2);
    grid.intensity = spec.intensity ?? 1;
    const total = spec.probes[0] * spec.probes[1] * spec.probes[2];
    const slice = 28;
    const passes = spec.bounces + 1;
    scene.add(grid);
    this.renderer.toneMapping = NoToneMapping;
    for (let pass = 0; pass < passes; pass++) {
      for (let start = 0; start < total; start += slice) {
        grid.bake(this.renderer, scene, { cubemapSize: 8, near: 0.03, far: 60, start, count: Math.min(slice, total - start), pass, bounces: 0 });
        progress((pass + start / total) / passes);
        await new Promise((r) => setTimeout(r));
      }
    }
    scene.environment = this.reflection(scene, spec.eye);
    progress(1);
    return grid;
  }

  /** Open places have no walls to bounce light: only take the reflection picture, from the sky down. */
  sky(scene: Scene, eye: [number, number, number], far = 600): void {
    alive(scene);
    scene.environment = this.reflection(scene, eye, far);
  }

  /**
   * A black reflection picture of the same size and kind as `sky` makes, for a scene that is still
   * being built: nothing is drawn for it, so no program is compiled, and the programs compiled
   * afterwards are the ones the real picture needs. Take the real one with `sky` before a frame is shown.
   */
  blankSky(scene: Scene): void {
    alive(scene);
    const r = this.renderer;
    const target = new WebGLCubeRenderTarget(128, { type: HalfFloatType });
    const before = r.getRenderTarget();
    const colour = r.getClearColor(new Color());
    const alpha = r.getClearAlpha();
    r.setClearColor(0x000000, 1);
    for (let face = 0; face < 6; face++) { r.setRenderTarget(target, face); r.clear(); }
    r.setRenderTarget(before);
    r.setClearColor(colour, alpha);
    const pmrem = new PMREMGenerator(r);
    const held = pmrem.fromCubemap(target.texture);
    pmrem.dispose();
    target.dispose();
    this.skies.get(scene)?.dispose();
    this.skies.set(scene, held);
    scene.environment = held.texture;
  }

  /** Free a scene's reflection picture, when the scene itself is being thrown away. */
  disposeSky(scene: Scene): void {
    this.skies.get(scene)?.dispose();
    this.skies.delete(scene);
    scene.environment = null;
  }

  /**
   * Roughly what the picture's own buffers take, in bytes: about six full-size half-float
   * pictures (the scene, the passes' two work buffers, depth and normals, shade at half size
   * twice, the glow's chain of smaller copies). An estimate for the memory check.
   */
  pictureBytes(): number {
    const size = this.renderer.getDrawingBufferSize(new Vector2());
    return size.x * size.y * 8 * 6;
  }

  /** Show nothing, so no pass of the picture still holds the scene that is about to be freed. */
  clear(): void {
    this.scene = new Scene();
    this.build();
  }

  private reflection(scene: Scene, eye: [number, number, number], far = 60): Texture {
    const target = new WebGLCubeRenderTarget(128, { type: HalfFloatType });
    const cube = new CubeCamera(0.05, far, target);
    cube.position.set(...eye);
    cube.updateMatrixWorld(true);
    cube.update(this.renderer, scene);
    const pmrem = new PMREMGenerator(this.renderer);
    const held = pmrem.fromCubemap(target.texture);
    pmrem.dispose();
    target.dispose();
    // The picture taken before this one, if any, was still lighting the scene while this one was drawn.
    this.skies.get(scene)?.dispose();
    this.skies.set(scene, held);
    return held.texture;
  }
}

/** Dispose whatever a pass holds that knows how, except what it only borrows: the renderer, the scene and the camera. */
function freeHelpers(pass: object): void {
  for (const v of Object.values(pass) as unknown[]) {
    if (!v || typeof v !== 'object') continue;
    const x = v as { dispose?: () => void; isWebGLRenderer?: boolean; isObject3D?: boolean };
    if (typeof x.dispose !== 'function' || x.isWebGLRenderer || x.isObject3D) continue;
    x.dispose();
  }
}

/** A scene that open/dispose has freed holds batches without their textures: drawing it would throw deep inside three. */
function alive(scene: Scene): void {
  if (import.meta.env.DEV && scene.userData.dead) throw new Error('This scene has been disposed and cannot be drawn again');
}
