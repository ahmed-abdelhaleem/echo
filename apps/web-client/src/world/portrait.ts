import { Color, DirectionalLight, HalfFloatType, HemisphereLight, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Scene, WebGLRenderTarget, type Texture, type WebGLRenderer } from 'three';
import type { Person } from '../character/person';
import { painted, seeded } from './models';

/** Take the photograph: Noor outdoors, head thrown back a little, laughing. */
export function portrait(renderer: WebGLRenderer, who: Person): Texture {
  const scene = new Scene();
  const random = seeded(11);
  // An out-of-focus park behind.
  const park = painted(400, 520, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 520);
    g.addColorStop(0, '#f2dfb4');
    g.addColorStop(0.5, '#b9bd84');
    g.addColorStop(1, '#5f7d57');
    c.fillStyle = g;
    c.fillRect(0, 0, 400, 520);
    for (let i = 0; i < 170; i++) {
      c.globalAlpha = 0.05 + random() * 0.08;
      c.fillStyle = ['#fff3cf', '#e2c47d', '#7fa066', '#456b4b'][Math.floor(random() * 4)];
      c.beginPath();
      c.arc(random() * 400, random() * 520, 14 + random() * 34, 0, 7);
      c.fill();
    }
    c.globalAlpha = 1;
  });
  const back = new Mesh(new PlaneGeometry(2.2, 2.86), new MeshBasicMaterial({ map: park }));
  back.position.set(0, 1.55, -1.4);
  scene.add(back, new HemisphereLight(0xfff0d8, 0x8a8a60, 1.5));
  const sun = new DirectionalLight(0xffd9a0, 2.6);
  sun.position.set(1.6, 2.6, 1.2);
  scene.add(sun);
  who.place(0, 0, 0.32);
  for (let i = 0; i < 10; i++) who.update(1 / 60);
  const move = (bone: string, up: number, out: number, forward = 0): void => {
    const b = who.bone(bone);
    const p = b.getWorldPosition(sun.target.position.clone());
    p.y += up;
    p.x += out;
    p.z += forward;
    b.parent!.worldToLocal(p);
    b.position.copy(p);
    b.updateMatrixWorld(true);
  };
  move('Bip01_LMouthCorner', 0.0125, 0.011, -0.006);
  move('Bip01_RMouthCorner', 0.0125, -0.011, -0.006);
  move('Bip01_LCheek', 0.009, 0.003);
  move('Bip01_RCheek', 0.009, -0.003);
  move('Bip01_MJaw', -0.008, 0);
  move('Bip01_MBottomLip', -0.006, 0);
  move('Bip01_MUpperLip', 0.004, 0);
  for (const n of ['Bip01_LEyeBlinkBottom', 'Bip01_REyeBlinkBottom']) move(n, 0.002, 0);
  for (const n of ['Bip01_LInnerEyebrow', 'Bip01_RInnerEyebrow', 'Bip01_LOuterEyebrow', 'Bip01_ROuterEyebrow']) move(n, 0.003, 0);
  who.bone('Bip01_Head').rotation.z += 0.16;
  scene.add(who.object);
  scene.background = new Color(0xe8d8b0);
  const camera = new PerspectiveCamera(24, 0.168 / 0.218, 0.1, 10);
  camera.position.set(0.1, 1.52, 1.35);
  camera.lookAt(0.02, 1.5, 0);
  const target = new WebGLRenderTarget(512, 664, { samples: 4, type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  who.object.removeFromParent();
  target.texture.anisotropy = 8;
  return target.texture;
}
