import { Uniform, Vector3 } from 'three';
import { BlendFunction, Effect } from 'postprocessing';

/**
 * A place's own grading of the finished picture, per light. The tone curve (AgX) keeps bright
 * colours from clipping by drawing them toward grey, which suits Harbor's evening and makes a
 * clear noon look hazy: a deep blue sky comes out slate, wet sand grey, a turquoise lagoon
 * milky. A grade gives back what the place needs, after the curve, in the same final pass (a
 * dozen instructions a pixel). Every field left out, or a place with no grade at all, changes nothing.
 */
export interface Grade {
  /** Brightness before the tone curve, as a factor on the look's own exposure. 1 changes nothing. */
  exposure?: number;
  /** Contrast about middle grey: 0 none, 0.4 a clear sunny day, 1 very hard; below 0 flatter. */
  contrast?: number;
  /** Colour given back: 0 none, 0.3 clear air, 0.6 very vivid. Pale colours gain most, strong ones little, so skin and lamps do not burn. Below 0 takes colour away. */
  saturation?: number;
  /** White balance of the whole picture: above 0 warmer (toward gold), below cooler (toward blue). -1..1; 0.2 is plain to see. */
  warmth?: number;
  /** Warm light against cool shade: gold into the bright half and blue into the dark half, 0..1. Below 0 the other way round (cool lights, warm shade). */
  split?: number;
}

/** The numbers the shader works with, from a grade. Pure, so it can be tested: no grade gives the identity. */
export function gradeValues(g: Grade | null | undefined): { balance: [number, number, number]; lit: [number, number, number]; shade: [number, number, number]; contrast: number; saturation: number } {
  const w = clamp(g?.warmth ?? 0, -1, 1);
  const s = clamp(g?.split ?? 0, -1, 1);
  // Warmer: more red, less blue, the brightness kept (Rec. 709 weights).
  const tint = (k: number): [number, number, number] => {
    const c: [number, number, number] = [1 + 0.3 * k, 1 + 0.04 * k, 1 - 0.34 * k];
    const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    return [c[0] / l, c[1] / l, c[2] / l];
  };
  return { balance: tint(w), lit: tint(s * 0.45), shade: tint(-s * 0.6), contrast: clamp(g?.contrast ?? 0, -1, 1.5), saturation: clamp(g?.saturation ?? 0, -1, 1.5) };
}

/**
 * What the shader does to one tone-mapped colour (linear, 0..1), in plain code: the same steps
 * in the same order, for tests and for anyone choosing values.
 */
export function graded(rgb: readonly [number, number, number], g: Grade | null | undefined): [number, number, number] {
  const v = gradeValues(g);
  let c = rgb.map((x, i) => Math.max(x, 0) * v.balance[i]);
  const luma = (x: number[]): number => 0.2126 * x[0] + 0.7152 * x[1] + 0.0722 * x[2];
  const k = smooth(0.25, 0.8, Math.sqrt(luma(c)));
  c = c.map((x, i) => x * (v.shade[i] + (v.lit[i] - v.shade[i]) * k));
  // The S-curve on the eye's own scale (a square root is near enough), fixed at black, middle and white.
  c = c.map((x) => { const q = Math.sqrt(clamp(x, 0, 1)); const s = q * q * (3 - 2 * q); const out = q + (s - q) * v.contrast; return out * out; });
  const l = luma(c);
  const span = Math.max(...c) - Math.min(...c);
  const more = 1 + v.saturation * (v.saturation > 0 ? 1 - 0.55 * span : 1);
  return c.map((x) => clamp(l + (x - l) * more, 0, 1)) as [number, number, number];
}

/** The grade as one more step of the final pass. */
export class GradeEffect extends Effect {
  constructor(g: Grade) {
    super('GradeEffect', /* glsl */ `
      uniform vec3 uBalance, uLit, uShade;
      uniform float uContrast, uSaturation;
      void mainImage( const in vec4 inputColor, const in vec2 uv, out vec4 outputColor ) {
        vec3 c = max( inputColor.rgb, 0.0 ) * uBalance;
        const vec3 W = vec3( 0.2126, 0.7152, 0.0722 );
        c *= mix( uShade, uLit, smoothstep( 0.25, 0.8, sqrt( dot( c, W ) ) ) );
        vec3 q = sqrt( clamp( c, 0.0, 1.0 ) );
        q = mix( q, q * q * ( 3.0 - 2.0 * q ), uContrast );
        c = q * q;
        float l = dot( c, W );
        float span = max( c.r, max( c.g, c.b ) ) - min( c.r, min( c.g, c.b ) );
        float more = 1.0 + uSaturation * ( uSaturation > 0.0 ? 1.0 - 0.55 * span : 1.0 );
        outputColor = vec4( clamp( l + ( c - l ) * more, 0.0, 1.0 ), inputColor.a );
      }`, {
      blendFunction: BlendFunction.SET,
      uniforms: new Map<string, Uniform>([
        ['uBalance', new Uniform(new Vector3(1, 1, 1))], ['uLit', new Uniform(new Vector3(1, 1, 1))], ['uShade', new Uniform(new Vector3(1, 1, 1))],
        ['uContrast', new Uniform(0)], ['uSaturation', new Uniform(0)],
      ]),
    });
    this.set(g);
  }

  set(g: Grade): void {
    const v = gradeValues(g);
    (this.uniforms.get('uBalance')!.value as Vector3).set(...v.balance);
    (this.uniforms.get('uLit')!.value as Vector3).set(...v.lit);
    (this.uniforms.get('uShade')!.value as Vector3).set(...v.shade);
    this.uniforms.get('uContrast')!.value = v.contrast;
    this.uniforms.get('uSaturation')!.value = v.saturation;
  }
}

const clamp = (x: number, a: number, b: number): number => Math.min(Math.max(x, a), b);
const smooth = (a: number, b: number, x: number): number => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
