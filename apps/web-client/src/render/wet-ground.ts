import {
  HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, PerspectiveCamera, Plane, Vector2, Vector3, Vector4, WebGLRenderTarget,
  type Camera, type MeshStandardMaterial, type Object3D, type Scene, type WebGLRenderer,
} from 'three';

export interface WetOptions {
  /** Share of the surface under standing water, 0..1. */
  puddles?: number;
  /** World size of one puddle blob in metres. */
  scale?: number;
  /** How strongly the merely damp surface mirrors, 0..1. */
  sheen?: number;
  /** GLSL float expression in `p` (world xz) added to the puddle field, e.g. gutters. */
  mask?: string;
  /** Roughness of the mirror at the wettest spot. */
  gloss?: number;
  /** Open water instead of a pavement: no texture shows through, and it waves. */
  water?: boolean;
  /** Darken the surface where it is wet. */
  darken?: number;
}

const mirror = new PerspectiveCamera();
const plane = new Plane();
const clip = new Vector4();
const q = new Vector4();
const eye = new Vector3();
const look = new Vector3();
const target = new Vector3();
const normal = new Vector3(0, 1, 0);
const rotation = new Matrix4();
const size = new Vector2();
const lastView = new Matrix4();

/**
 * Rain-soaked ground. One mirrored camera renders the scene upside down into a
 * half-resolution mipmapped target; each wet material reads it through its own puddle
 * mask, blurring by roughness and fading by Fresnel, with rain rings disturbing it.
 */
export class WetGround {
  readonly target: WebGLRenderTarget;
  readonly uniforms = {
    tMirror: { value: null as unknown as WebGLRenderTarget['texture'] },
    mirrorMatrix: { value: new Matrix4() },
    mirrorLevels: { value: 6 },
    mirrorTexel: { value: new Vector2(1 / 512, 1 / 512) },
    wetTime: { value: 0 },
    mirrorOn: { value: 1 },
  };
  /** False while light is being baked: reflections are only for the eye. */
  enabled = true;
  /** Render every Nth frame when the camera is still. */
  every = 1;
  /** Things that never show in puddles: rain, tiny props. */
  readonly hidden: Object3D[] = [];
  /** Nothing further than this shows in puddles. */
  far = 60;
  private readonly grounds: Mesh[] = [];
  private frame = 0;
  private due = true;

  constructor(private readonly renderer: WebGLRenderer, private readonly scene: Scene, private readonly height = 0, public scale = 0.5) {
    this.target = new WebGLRenderTarget(8, 8, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, depthBuffer: true });
    this.uniforms.tMirror.value = this.target.texture;
  }

  /** Make a surface take the reflection. */
  attach(mesh: Mesh): void {
    this.grounds.push(mesh);
    mesh.onBeforeRender = (_r, _s, camera) => this.render(camera);
  }

  /** Once per game frame. */
  tick(time: number): void {
    this.uniforms.wetTime.value = time;
    this.frame++;
    this.due = true;
  }

  private render(camera: Camera): void {
    if (!this.enabled || !(camera as PerspectiveCamera).isPerspectiveCamera) return;
    const cam = camera as PerspectiveCamera;
    cam.updateMatrixWorld();
    // Several passes per frame may draw the ground; take the picture once, and again
    // whenever the camera jumped (stills, cuts).
    const moved = !lastView.equals(cam.matrixWorld);
    if (!moved && !this.due) return;
    if (!moved && this.frame % this.every !== 0) return;
    this.due = false;
    lastView.copy(cam.matrixWorld);

    const r = this.renderer;
    r.getDrawingBufferSize(size);
    const w = Math.max(64, Math.round(size.x * this.scale));
    const h = Math.max(64, Math.round(size.y * this.scale));
    if (this.target.width !== w || this.target.height !== h) {
      this.target.setSize(w, h);
      this.uniforms.mirrorLevels.value = Math.floor(Math.log2(Math.max(w, h)));
      this.uniforms.mirrorTexel.value.set(1 / w, 1 / h);
    }

    eye.setFromMatrixPosition(cam.matrixWorld);
    if (eye.y < this.height) return;
    rotation.extractRotation(cam.matrixWorld);
    look.set(0, 0, -1).applyMatrix4(rotation).add(eye);
    const at = target.set(0, this.height, 0);
    mirror.position.set(eye.x, 2 * this.height - eye.y, eye.z);
    look.y = 2 * this.height - look.y;
    mirror.up.set(0, 1, 0).applyMatrix4(rotation).reflect(normal);
    mirror.lookAt(look);
    mirror.updateMatrixWorld();
    mirror.projectionMatrix.copy(cam.projectionMatrix);
    // Pull the far plane in: distant things are lost in the haze of a puddle anyway.
    const near = cam.near;
    const far = Math.min(cam.far, this.far);
    mirror.projectionMatrix.elements[10] = -(far + near) / (far - near);
    mirror.projectionMatrix.elements[14] = (-2 * far * near) / (far - near);
    mirror.projectionMatrix.elements[8] *= -1;
    mirror.projectionMatrix.elements[12] *= -1;
    this.uniforms.mirrorMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse);

    // Oblique near plane, so nothing under the ground leaks into the mirror.
    plane.setFromNormalAndCoplanarPoint(normal, at).applyMatrix4(mirror.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const p = mirror.projectionMatrix.elements;
    q.set((Math.sign(clip.x) + p[8]) / p[0], (Math.sign(clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    p[2] = clip.x;
    p[6] = clip.y;
    p[10] = clip.z + 1;
    p[14] = clip.w;

    const restore: Object3D[] = [];
    for (const o of [...this.grounds, ...this.hidden]) if (o.visible) { o.visible = false; restore.push(o); }
    const current = r.getRenderTarget();
    const shadows = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.target);
    r.state.buffers.depth.setMask(true);
    if (!r.autoClear) r.clear();
    r.render(this.scene, mirror);
    r.setRenderTarget(current);
    r.shadowMap.autoUpdate = shadows;
    for (const o of restore) o.visible = true;
  }

  /** Turn a standard material into a wet one that reads the mirror. */
  wet(material: MeshStandardMaterial, o: WetOptions = {}): MeshStandardMaterial {
    const previous = material.onBeforeCompile;
    const key = `${material.customProgramCacheKey()}|wet${JSON.stringify(o)}`;
    material.customProgramCacheKey = () => key;
    material.onBeforeCompile = (s, r) => {
      previous.call(material, s, r);
      Object.assign(s.uniforms, this.uniforms);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWetWorld;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvWetWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\n${WET_COMMON}\n${wetField(o)}`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          float wetPuddle = wetMask( vWetWorld.xz );
          float wetDamp = ${o.water ? '1.0' : '0.8'};
          roughnessFactor = mix( mix( roughnessFactor, roughnessFactor * 0.55, wetDamp ), ${(o.gloss ?? 0.04).toFixed(3)}, wetPuddle );`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          {
            vec3 flat_ = normalize( vNormal );
            normal = normalize( mix( normal, flat_, wetPuddle * 0.92 ) );
            vec2 rip = wetRipples( vWetWorld.xz, wetTime ) * ( 0.12 + 0.88 * wetPuddle )${o.water ? ' + wetWaves( vWetWorld.xz, wetTime )' : ''};
            normal = normalize( normal + ( viewMatrix * vec4( rip.x, 0.0, rip.y, 0.0 ) ).xyz );
          }`)
        .replace('#include <opaque_fragment>', `{
            vec3 wn = inverseTransformDirection( normal, viewMatrix );
            vec4 mp = mirrorMatrix * vec4( vWetWorld, 1.0 );
            vec2 muv = mp.xy / mp.w + wn.xz * vec2( 0.25, 0.6 ) * ${o.water ? '0.5' : '0.18'};
            float lod = clamp( roughnessFactor * 1.6, 0.0, 1.0 ) * mirrorLevels * 0.62;
            // Wet roads smear lights into tall streaks; sample along the screen vertical.
            vec3 refl = vec3( 0.0 ); float total = 0.0;
            float reach = mirrorTexel.y * exp2( lod ) * ${o.water ? '2.6' : '1.8'};
            for ( int i = -3; i <= 3; i ++ ) {
              float wgt = 1.0 - abs( float( i ) ) * 0.22;
              refl += textureLod( tMirror, clamp( muv + vec2( 0.0, float( i ) * reach ), 0.001, 0.999 ), lod ).rgb * wgt;
              total += wgt;
            }
            refl /= total;
            float nv = clamp( dot( normal, normalize( vViewPosition ) ), 0.0, 1.0 );
            float fres = 0.025 + 0.975 * pow( 1.0 - nv, 5.0 );
            float amount = mix( ${(o.sheen ?? 0.45).toFixed(3)}, 1.0, wetPuddle ) * mirrorOn;
            float k = clamp( fres * amount * 1.15 + amount * 0.04, 0.0, 1.0 );
            outgoingLight = outgoingLight * ( 1.0 - k * 0.7 ) + refl * k;
          }
          #include <opaque_fragment>`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          diffuseColor.rgb *= mix( ${(1 - (o.darken ?? 0.35)).toFixed(3)}, ${o.water ? '1.0' : '0.42'}, wetMask( vWetWorld.xz ) );`);
    };
    material.needsUpdate = true;
    return material;
  }
}

function wetField(o: WetOptions): string {
  const s = 1 / (o.scale ?? 2.2);
  const cover = o.puddles ?? 0.3;
  return /* glsl */`
    float wetMask( vec2 p ) {
      ${o.water ? 'return 1.0;' : ''}
      float n = wetNoise( p * ${s.toFixed(4)} ) * 0.62 + wetNoise( p * ${(s * 2.7).toFixed(4)} + 7.3 ) * 0.28 + wetNoise( p * ${(s * 9.0).toFixed(4)} + 3.1 ) * 0.1;
      n += ${o.mask ?? '0.0'};
      float edge = ${(1 - cover).toFixed(3)};
      return smoothstep( edge, edge + 0.05, n );
    }`;
}

const WET_COMMON = /* glsl */`
  uniform sampler2D tMirror; uniform mat4 mirrorMatrix; uniform float mirrorLevels, wetTime, mirrorOn; uniform vec2 mirrorTexel;
  varying vec3 vWetWorld;
  float wetHash( vec2 p ) { p = fract( p * vec2( 233.34, 851.73 ) ); p += dot( p, p + 23.45 ); return fract( p.x * p.y ); }
  float wetNoise( vec2 p ) {
    vec2 i = floor( p ); vec2 f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( wetHash( i ), wetHash( i + vec2( 1, 0 ) ), f.x ), mix( wetHash( i + vec2( 0, 1 ) ), wetHash( i + vec2( 1, 1 ) ), f.x ), f.y );
  }
  // Expanding rings where drops land; returns a slope in world xz.
  vec2 wetRipples( vec2 p, float t ) {
    vec2 slope = vec2( 0.0 );
    for ( int layer = 0; layer < 2; layer ++ ) {
      float fl = float( layer );
      vec2 g = p * ( 3.3 + fl * 1.9 ) + fl * 17.0;
      vec2 id = floor( g );
      vec2 c = vec2( wetHash( id ), wetHash( id + 5.1 ) );
      vec2 f = fract( g ) - 0.25 - c * 0.5;
      float phase = fract( t * ( 0.9 + 0.5 * c.x ) + c.y * 7.0 );
      float r = length( f ) + 1e-4;
      float d = r - phase * 0.42;
      float ring = sin( d * 60.0 ) * exp( -d * d * 700.0 ) * ( 1.0 - phase ) * ( 1.0 - phase );
      slope += f / r * ring * 0.55;
    }
    return slope;
  }
  vec2 wetWaves( vec2 p, float t ) {
    float a = wetNoise( p * vec2( 0.5, 1.6 ) + vec2( t * 0.25, t * 0.1 ) );
    float b = wetNoise( p * vec2( 1.4, 0.7 ) - vec2( t * 0.18, -t * 0.22 ) + 4.0 );
    float c = wetNoise( p * 3.1 + vec2( t * 0.4, 0.0 ) + 9.0 );
    return vec2( a - 0.5, b - 0.5 ) * 0.5 + vec2( c - 0.5 ) * 0.18;
  }
`;
