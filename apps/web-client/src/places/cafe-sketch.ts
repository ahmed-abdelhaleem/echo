import { MeshNormalMaterial, ShaderMaterial, type PerspectiveCamera, type Scene, WebGLRenderTarget, type WebGLRenderer } from 'three';
import { seeded } from '../world/models';

/** View-space depth in metres, split over two 8-bit channels. */
const depthMaterial = new ShaderMaterial({
  vertexShader: /* glsl */`
    #include <common>
    #include <skinning_pars_vertex>
    varying float vDepth;
    void main() {
      #include <skinbase_vertex>
      #include <begin_vertex>
      #include <skinning_vertex>
      vec4 mv = modelViewMatrix * vec4( transformed, 1.0 );
      vDepth = -mv.z;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */`
    varying float vDepth;
    void main() {
      float d = clamp( vDepth / 16.0, 0.0, 0.9999 ) * 255.0;
      gl_FragColor = vec4( floor( d ) / 255.0, fract( d ), 0.0, 1.0 );
    }`,
});

function grab(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, target: WebGLRenderTarget, w: number, h: number): Uint8Array {
  renderer.setRenderTarget(target);
  renderer.clear();
  renderer.render(scene, camera);
  const out = new Uint8Array(w * h * 4);
  renderer.readRenderTargetPixels(target, 0, 0, w, h, out);
  return out;
}

/**
 * Turn a real view of the scene into a pencil drawing on cream paper: contour lines
 * from depth and normal breaks, and cross-hatching that follows the light.
 */
export function pencilSketch(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, canvas: HTMLCanvasElement): void {
  const W = canvas.width;
  const H = canvas.height;
  const target = new WebGLRenderTarget(W, H);
  const before = renderer.getRenderTarget();
  const override = scene.overrideMaterial;
  const background = scene.background;
  const colour = grab(renderer, scene, camera, target, W, H);
  scene.background = null;
  scene.overrideMaterial = new MeshNormalMaterial();
  const normal = grab(renderer, scene, camera, target, W, H);
  scene.overrideMaterial = depthMaterial;
  const depth = grab(renderer, scene, camera, target, W, H);
  scene.overrideMaterial = override;
  scene.background = background;
  renderer.setRenderTarget(before);
  target.dispose();

  // Render targets come out bottom-up.
  const at = (x: number, y: number): number => ((H - 1 - y) * W + x) * 4;
  const n = W * H;
  const tone = new Float32Array(n);
  const dist = new Float32Array(n);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = at(x, y);
    const l = (0.3 * colour[i] + 0.59 * colour[i + 1] + 0.11 * colour[i + 2]) / 255;
    tone[y * W + x] = l / (1 + l);
    dist[y * W + x] = (depth[i] + depth[i + 1] / 255) / 255 * 16;
  }
  // Stretch the tones so the darkest corner is dark and the lamps are paper white.
  const sorted = Float32Array.from(tone).sort();
  const lo = sorted[Math.floor(n * 0.04)];
  const hi = sorted[Math.floor(n * 0.985)];
  for (let i = 0; i < n; i++) tone[i] = Math.min(Math.max((tone[i] - lo) / Math.max(hi - lo, 1e-3), 0), 1) ** 0.75;

  const edge = new Float32Array(n);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const k = y * W + x;
    let nEdge = 0;
    const c = at(x, y);
    for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) {
      const a = at(x + dx, y + dy);
      const b = at(x - dx, y - dy);
      nEdge = Math.max(nEdge, (Math.abs(normal[a] - normal[b]) + Math.abs(normal[a + 1] - normal[b + 1]) + Math.abs(normal[a + 2] - normal[b + 2])) / 255);
    }
    const d = dist[k];
    const dd = Math.max(Math.abs(dist[k + 1] - dist[k - 1]), Math.abs(dist[k + W] - dist[k - W])) / Math.max(d, 0.3);
    const flat = normal[c] + normal[c + 1] + normal[c + 2] === 0 ? 0 : 1;
    edge[k] = Math.max(Math.min(Math.max(nEdge - 0.32, 0) * 2.2, 1), Math.min(Math.max(dd - 0.035, 0) * 9, 1)) * flat;
  }

  const c = canvas.getContext('2d')!;
  const image = c.createImageData(W, H);
  const random = seeded(5);
  const grain = new Float32Array(n);
  for (let i = 0; i < n; i++) grain[i] = random();
  const paper = [239, 230, 212];
  const lead = [34, 33, 38];
  const wobble = (x: number, y: number, f: number): number => Math.sin(x * 0.07 * f + Math.sin(y * 0.05) * 2) * 0.6 + Math.sin(y * 0.11 * f) * 0.4;
  const hatch = (x: number, y: number, angle: number, spacing: number, width: number): number => {
    const u = (x * Math.cos(angle) + y * Math.sin(angle)) / spacing + wobble(x, y, 1) * 0.08;
    const f = Math.abs(u - Math.round(u));
    // Strokes fade in and out along their length like a hand lifting the pencil.
    const along = 0.6 + 0.4 * Math.sin((x * Math.sin(angle) - y * Math.cos(angle)) * 0.045 + Math.floor(u) * 1.7);
    return Math.max(0, 1 - f / width) * along;
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = y * W + x;
    const t = tone[k];
    let ink = 0;
    if (t < 0.82) ink = Math.max(ink, hatch(x, y, 0.78, 5.2, 0.24) * 0.5 * Math.min((0.82 - t) / 0.12, 1));
    if (t < 0.58) ink = Math.max(ink, hatch(x, y, -0.78, 5.6, 0.24) * 0.6 * Math.min((0.58 - t) / 0.12, 1));
    if (t < 0.36) ink = Math.max(ink, hatch(x, y, 0.15, 4.4, 0.26) * 0.62 * Math.min((0.36 - t) / 0.1, 1));
    if (t < 0.18) ink = Math.max(ink, 0.35 + hatch(x, y, 1.35, 3.6, 0.3) * 0.4);
    // Smudged graphite under the hatching keeps the forms readable.
    ink = Math.max(ink, (1 - t) * 0.22);
    let line = 0;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const xx = Math.min(Math.max(x + ox, 0), W - 1);
      const yy = Math.min(Math.max(y + oy, 0), H - 1);
      line = Math.max(line, edge[yy * W + xx] * (ox === 0 && oy === 0 ? 1 : 0.55));
    }
    ink = Math.max(ink, line * (0.85 + 0.15 * wobble(x, y, 0.6)));
    // The drawing thins out toward the page edges, unfinished.
    const ex = Math.min(x, W - 1 - x) / W;
    const ey = Math.min(y, H - 1 - y) / H;
    const fade = Math.min(Math.max((Math.min(ex * 1.25, ey) - 0.035 + (grain[(k * 7) % n] - 0.5) * 0.03) / 0.07, 0), 1);
    ink *= fade * (0.82 + 0.18 * grain[k]);
    const p = (grain[k] - 0.5) * 10;
    const o = k * 4;
    for (let ch = 0; ch < 3; ch++) image.data[o + ch] = paper[ch] + p + (lead[ch] - paper[ch]) * Math.min(ink, 1);
    image.data[o + 3] = 255;
  }
  c.putImageData(image, 0, 0);
}
