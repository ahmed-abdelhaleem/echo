import { Vector3 } from 'three';
import type { Person } from '../src/character/person';
import { Walker } from '../src/play/walker';
import { CollisionWorld } from '../src/world/collision';
import { loadPerson } from './support/body';

export const DT = 1 / 60;

/** A body on open flat ground with a walker, as the motions are given it. */
export async function mover(x = 0, z = 0, yaw = 0): Promise<{ person: Person; walker: Walker }> {
  const person = await loadPerson('noor', 'f');
  person.ground = () => 0;
  person.place(x, z, yaw);
  person.update(DT);
  const walker = new Walker(person, new CollisionWorld({ x0: -80, x1: 80, z0: -80, z1: 80 }));
  return { person, walker };
}

export function bonePos(person: Person, name: string, out = new Vector3()): Vector3 {
  return person.bone(name).getWorldPosition(out);
}

/** Every bone's world position is a finite number. */
export function allFinite(person: Person): boolean {
  let ok = true;
  const v = new Vector3();
  person.object.traverse((o) => { o.getWorldPosition(v); if (![v.x, v.y, v.z].every(Number.isFinite)) ok = false; });
  return ok;
}
