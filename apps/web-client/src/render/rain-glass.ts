import { Color, ShaderMaterial, Vector2, type ColorRepresentation } from 'three';

interface GlassOptions {
  /** Pane size in metres. */
  size: [number, number];
  sky: ColorRepresentation;
  horizon: ColorRepresentation;
  lights: [ColorRepresentation, ColorRepresentation];
  brightness?: number;
  /** 0 = opaque painted view, 1 = clear glass where only drops show. */
  clear?: number;
}

/**
 * Wet window at night. Drops bead, merge and slide; each bends the out-of-focus
 * city behind it like a tiny lens.
 */
export function rainGlass(o: GlassOptions): ShaderMaterial {
  return new ShaderMaterial({
    transparent: (o.clear ?? 0) > 0,
    depthWrite: (o.clear ?? 0) === 0,
    uniforms: {
      time: { value: 0 }, size: { value: new Vector2(...o.size) }, sky: { value: new Color(o.sky) }, horizon: { value: new Color(o.horizon) },
      lightA: { value: new Color(o.lights[0]) }, lightB: { value: new Color(o.lights[1]) }, gain: { value: o.brightness ?? 1 }, clear: { value: o.clear ?? 0 },
      flash: { value: 0 },
    },
    vertexShader: /* glsl */`
      varying vec2 vPane; varying vec3 vView; uniform vec2 size;
      void main() {
        vPane = ( uv ) * size;
        vec4 w = modelMatrix * vec4( position, 1.0 );
        vec3 d = w.xyz - cameraPosition;
        // View direction in the pane's own axes, for parallax behind the glass.
        vView = vec3( dot( d, normalize( modelMatrix[0].xyz ) ), d.y, dot( d, normalize( modelMatrix[2].xyz ) ) );
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      varying vec2 vPane; varying vec3 vView;
      uniform float time, gain, clear, flash; uniform vec3 sky, horizon, lightA, lightB;
      float hash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
      vec2 hash2( vec2 p ) { return vec2( hash( p ), hash( p + 17.13 ) ); }
      vec3 bokeh( vec2 p, float scale, float seed, float r, float density ) {
        vec2 g = p * scale; vec2 id = floor( g ); vec3 c = vec3( 0.0 );
        for ( int y = -1; y <= 1; y ++ ) for ( int x = -1; x <= 1; x ++ ) {
          vec2 k = id + vec2( x, y ); vec2 h = hash2( k + seed );
          if ( hash( k + seed * 3.1 ) > density ) continue;
          float d = length( g - k - 0.2 - h * 0.6 );
          float disc = smoothstep( r, r - 0.07, d ) * ( 0.65 + 0.5 * smoothstep( r * 0.5, r, d ) );
          vec3 tint = mix( lightA, lightB, step( 0.62, h.y ) );
          c += tint * disc * ( 0.35 + 0.65 * h.x );
        }
        return c;
      }
      vec3 city( vec2 p ) {
        float y = p.y;
        vec3 c = mix( horizon, sky, smoothstep( -0.2, 1.4, y ) );
        // Soft blocks of distant buildings.
        float skyline = 0.55 + 0.35 * sin( floor( p.x * 1.3 ) * 2.3 ) + 0.12 * sin( floor( p.x * 3.7 ) * 5.1 );
        c = mix( c, c * 0.42, smoothstep( skyline + 0.12, skyline - 0.12, y ) );
        float low = smoothstep( 1.0, 0.0, y );
        c += bokeh( p, 2.1, 1.0, 0.24, 0.42 ) * 0.5 * low;
        c += bokeh( p + 3.3, 3.4, 7.0, 0.2, 0.4 ) * 0.42 * smoothstep( 1.3, 0.1, y );
        return c;
      }
      // Returns lens offset in xy and coverage in z.
      vec3 beads( vec2 p, float scale, float amount ) {
        vec2 g = p * scale; vec2 id = floor( g ); vec2 h = hash2( id ); vec2 f = fract( g ) - 0.5;
        vec2 c = ( h - 0.5 ) * 0.55; float r = 0.09 + 0.16 * hash( id + 3.7 );
        float life = fract( time * 0.035 * ( 0.4 + h.x ) + h.y );
        r *= smoothstep( 0.0, 0.15, life ) * smoothstep( 1.0, 0.85, life ) * step( hash( id + 9.1 ), amount );
        vec2 d = f - c; d.y *= 0.86; float l = length( d );
        float m = smoothstep( r, r * 0.72, l );
        return vec3( d / max( r, 1e-3 ) * m, m );
      }
      vec3 runs( vec2 p, float scale ) {
        vec2 g = p * vec2( scale, scale * 0.32 ); float col = floor( g.x ); float h = hash( vec2( col, 4.0 ) );
        g.y += time * ( 0.1 + 0.16 * h ) + h * 7.0;
        vec2 id = vec2( col, floor( g.y ) ); vec2 k = hash2( id ); vec2 f = vec2( fract( g.x ) - 0.5, fract( g.y ) );
        float wander = sin( p.y * 9.0 + h * 30.0 ) * 0.12 + ( k.x - 0.5 ) * 0.4;
        float t = 0.18 + 0.1 * sin( time * 0.9 * k.y + k.x * 6.0 );
        vec2 d = vec2( f.x - wander, ( f.y - t ) * 3.1 ); float r = 0.15;
        float on = step( k.y, 0.55 );
        float head = smoothstep( r, r * 0.7, length( d ) ) * on;
        float trail = smoothstep( 0.075, 0.03, abs( f.x - wander ) ) * smoothstep( t, t + 0.08, f.y ) * smoothstep( 0.95, 0.4, f.y ) * on;
        // The trail breaks into small beads.
        float bead = smoothstep( 0.35, 0.12, abs( fract( g.y * 9.0 ) - 0.5 ) );
        return vec3( d / r * head + vec2( ( f.x - wander ) * 9.0, 0.0 ) * trail * 0.5, max( head, trail * ( 0.25 + 0.6 * bead ) ) );
      }
      void main() {
        vec3 a = beads( vPane, 21.0, 0.7 ) + beads( vPane + 5.7, 38.0, 0.6 ) * 0.7;
        vec3 b = runs( vPane, 9.0 ) + runs( vPane + 2.3, 14.0 ) * 0.8;
        vec3 w = a + b; w.z = clamp( w.z, 0.0, 1.0 );
        vec2 far = vPane * 0.35 + vView.xy / max( abs( vView.z ), 0.25 ) * 1.4;
        vec2 look = far + vec2( 0.3, 0.45 ) - w.xy * 0.9;
        vec3 c = city( look );
        // Mist that the drops have wiped away.
        c = mix( mix( c, horizon * 0.8, 0.22 ), c * 1.25, w.z );
        float rim = clamp( w.y * 0.5 + 0.2, 0.0, 1.0 ) * w.z;
        c += horizon * rim * 0.5 + flash * vec3( 0.5, 0.6, 0.8 );
        gl_FragColor = vec4( c * gain, clear > 0.0 ? mix( 1.0, w.z * 0.75 + 0.06, clear ) : 1.0 );
        #include <colorspace_fragment>
      }`,
  });
}
