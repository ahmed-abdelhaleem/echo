import { Vector3 } from 'three';

/**
 * Leaves the camera could not see past. The camera rig writes where the player's head is every
 * frame; materials that include SEE_THROUGH_GLSL thin out, in a fine dither, near the lens and
 * along the line from the lens to the head, so a crown overhead never fills the picture.
 */
export const SEE_THROUGH = {
  /** The head the camera follows. Far below the world until a camera has moved. */
  uSeeFocus: { value: new Vector3(0, -1e4, 0) },
  /** How far people who come between the lens and that head may thin out, 0 to 1. */
  uSeePeople: { value: 0 },
};

/**
 * People only give way while the camera simply follows on foot or by car. In a close look, or
 * squeezed against a wall, everybody is drawn whole, hands and arms above all.
 */
export function seeThroughPeople(amount: number): void { SEE_THROUGH.uSeePeople.value = amount; }

/** Moves the head the leaves keep clear of. */
export function seeThroughFocus(x: number, y: number, z: number): void {
  SEE_THROUGH.uSeeFocus.value.set(x, y, z);
}

/**
 * GLSL for a fragment shader: `seeFade( worldPosition )` is 0 for leaves to keep and up to 1 for
 * leaves to hide; `seeDither()` is the threshold a fragment is dropped above. Needs cameraPosition.
 */
export const SEE_THROUGH_GLSL = /* glsl */ `
uniform vec3 uSeeFocus;
float seeFade( vec3 at, float nearFrom, float nearTo, float wide ) {
  vec3 e = at - cameraPosition;
  float near = 1.0 - smoothstep( nearFrom, nearTo, length( e ) );
  vec3 seg = uSeeFocus - cameraPosition;
  float len2 = max( dot( seg, seg ), 1e-4 );
  float t = clamp( dot( e, seg ) / len2, 0.0, 1.0 );
  float off = length( e - seg * t );
  // Clear round the line of sight, all the way to just past the head.
  float between = ( 1.0 - smoothstep( wide * 0.45, wide, off ) ) * step( len2, 900.0 );
  return clamp( max( near, between ), 0.0, 1.0 );
}
float seeBayer2( vec2 a ) { a = floor( a ); return fract( dot( a, vec2( 0.5, a.y * 0.75 ) ) ); }
float seeDither() {
  // 4x4 ordered dither: a fade reads as thinning leaves, not as glass.
  vec2 p = gl_FragCoord.xy;
  return seeBayer2( 0.5 * p ) * 0.25 + seeBayer2( p ) + 0.03125;
}
`;

/**
 * Added to people's materials: whoever steps between the lens and the head it follows thins out,
 * the whole upright body at once, so passers-by never fill the picture. The one being followed
 * and anyone level with them stay as they are. Shadows stay whole too.
 */
export const SEE_PEOPLE_GLSL = /* glsl */ `
uniform float uSeePeople;
void seePeople( vec3 fromEye ) {
  if ( uSeePeople < 0.01 ) return;
  vec2 seg = uSeeFocus.xz - cameraPosition.xz;
  float len = max( length( seg ), 1e-3 );
  vec2 dir = seg / len;
  float along = dot( fromEye.xz, dir );
  float off = abs( dir.x * fromEye.z - dir.y * fromEye.x );
  float fade = ( 1.0 - smoothstep( 0.42, 0.72, off ) ) * ( 1.0 - smoothstep( len - 0.85, len - 0.55, along ) );
  fade = max( fade, 1.0 - smoothstep( 0.45, 0.8, length( fromEye.xz ) ) );
  if ( fade * uSeePeople * 0.86 > seeDither() ) discard;
}
`;
