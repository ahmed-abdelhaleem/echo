import { Color, CylinderGeometry, Mesh, MeshStandardMaterial, PlaneGeometry, PointLight, Scene, Vector3 } from 'three';
import { Fire } from '../open/fire';
import type { LabStart } from '../open/lab';
import { plainSky } from '../open/stub';

/**
 * The shared fire (`src/open/fire.ts`) on open ground: `/?lab=fire&hour=night|day&wind=0.4`.
 * A camp fire in the middle and a smaller one in a barrel beside it.
 * `eye=x,y,z&at=x,y,z` sets the camera.
 */
const start: LabStart = ({ stage, params, own }) => {
  const scene = new Scene();
  const night = params.get('hour') !== 'day';
  const sun = plainSky(scene, night ? { sky: 0x0b1020, sun: 0x8fa6d8, reach: 10 } : { sky: 0x9cc2dc, sun: 0xfff1dc, reach: 10 });
  if (night) { sun.intensity = 0.25; scene.background = new Color(0x070a14); }
  const ground = new Mesh(new PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: night ? 0x8a7a5e : 0xd9bf92, roughness: 1 }));
  ground.receiveShadow = true;
  scene.add(ground);
  own.add(ground.geometry);
  own.add(ground.material);
  const wind = { x: Number(params.get('wind') ?? 0.3), z: 0.1 };
  const camp = new Fire(own, { wind, seed: 1 });
  camp.object.position.set(0, 0.05, 0);
  const barrel = new Mesh(new CylinderGeometry(0.3, 0.28, 0.85, 14, 1, true), new MeshStandardMaterial({ color: 0x2b2522, roughness: 0.8 }));
  barrel.position.set(1.8, 0.425, -0.4);
  const small = new Fire(own, { height: 0.5, width: 0.42, sparks: 12, wind, seed: 2 });
  small.object.position.set(1.8, 0.8, -0.4);
  const lampA = new PointLight(0xff8a3a, 0, 9, 1.6);
  lampA.position.set(0, 0.7, 0);
  const lampB = new PointLight(0xff8a3a, 0, 6, 1.6);
  lampB.position.set(1.8, 1.3, -0.4);
  scene.add(camp.object, small.object, barrel, lampA, lampB);
  own.add(barrel.geometry);
  own.add(barrel.material);
  stage.show(scene, { exposure: 1, bloom: night ? 0.5 : 0.25, vignette: 0.2 }, 200);
  const nums = (key: string, fallback: number[]): number[] => {
    const v = (params.get(key) ?? '').split(',').map(Number);
    return v.length === 3 && v.every(Number.isFinite) ? v : fallback;
  };
  const eye = nums('eye', [0.9, 1.0, 3.4]);
  const at = nums('at', [0.7, 0.55, 0]);
  const look = new Vector3(at[0], at[1], at[2]);
  return {
    update(_dt, now) {
      lampA.intensity = camp.update(now) * (night ? 14 : 4);
      lampB.intensity = small.update(now) * (night ? 7 : 2);
      stage.camera.position.set(eye[0], eye[1], eye[2]);
      stage.camera.lookAt(look);
    },
  };
};

export default start;
