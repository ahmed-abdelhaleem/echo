import { Color, Vector3, type Mesh, type MeshStandardMaterial } from 'three';
import type { Person } from '../character/person';

/** Something that lights people as they pass: a shop window (a strip of glass) or a lamp overhead. */
export interface Spill {
  x0: number;
  x1: number;
  z: number;
  y: number;
  /** Which way the light leaves the source, along z; 0 shines all round. */
  facing: number;
  color: number;
  power: number;
}

const toward = new Vector3();
const tint = new Color();

/**
 * How people are lit on a night street in a film: the windows they pass spill warm
 * light on them, a soft neutral fill keeps faces and clothes readable from wherever the
 * camera stands, and a faint rim separates them from the dark behind. Only the people
 * get it, so the street keeps its baked light.
 */
export class FilmLight {
  private readonly spill = { value: new Color() };
  private readonly from = { value: new Vector3(0, 1, 0) };
  private readonly fill = { value: new Color(0.048, 0.046, 0.046) };
  private readonly rim = { value: new Color(0.02, 0.022, 0.026) };

  constructor(private readonly person: Person, private readonly sources: Spill[]) {
    person.object.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      // A copy: the same body is lit differently indoors.
      const base = mesh.material as MeshStandardMaterial;
      const m = base.clone();
      const before = base.onBeforeCompile;
      const key = base.customProgramCacheKey();
      m.onBeforeCompile = (s, r) => {
        before.call(m, s, r);
        Object.assign(s.uniforms, { filmSpill: this.spill, filmFrom: this.from, filmFill: this.fill, filmRim: this.rim });
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 filmSpill, filmFrom, filmFill, filmRim;')
          .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
            {
              vec3 toEye = normalize( vViewPosition );
              float facing = clamp( dot( normal, toEye ), 0.0, 1.0 );
              vec3 worldN = inverseTransformDirection( normal, viewMatrix );
              float wrap = clamp( dot( worldN, filmFrom ) * 0.6 + 0.4, 0.0, 1.0 );
              reflectedLight.indirectDiffuse += material.diffuseColor * ( filmSpill * wrap + filmFill * ( 0.3 + 0.7 * facing ) );
              reflectedLight.indirectSpecular += filmRim * pow( 1.0 - facing, 3.0 );
            }`);
      };
      m.customProgramCacheKey = () => `${key}|film`;
      mesh.material = m;
    });
  }

  /** Gather the light reaching the person where they now stand. */
  update(): void {
    const p = this.person.position;
    const sum = this.spill.value.setRGB(0, 0, 0);
    const dir = this.from.value.set(0, 0, 0);
    for (const s of this.sources) {
      const x = Math.min(Math.max(p.x, s.x0), s.x1);
      toward.set(x - p.x, s.y - (p.y + 1.3), s.z - p.z);
      // Windows only light the street side of their glass.
      if (s.facing && Math.sign(p.z - s.z) !== s.facing) continue;
      const d2 = toward.lengthSq();
      const k = (0.6 * s.power) / (1 + d2 * 0.35);
      if (k < 0.004) continue;
      sum.add(tint.set(s.color).multiplyScalar(k));
      dir.addScaledVector(toward.normalize(), k);
    }
    if (dir.lengthSq() < 1e-6) dir.set(0, 1, 0); else dir.normalize();
  }
}
