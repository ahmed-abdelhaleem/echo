import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Group } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ClipLibrary } from '../../src/character/clips';
import { Person, type PersonModel } from '../../src/character/person';

export const PEOPLE = fileURLToPath(new URL('../../public/assets/people/', import.meta.url));

const buffer = (path: string): ArrayBuffer => {
  const b = readFileSync(path);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

let clips: ClipLibrary | null = null;
export function loadClips(): ClipLibrary {
  clips ??= new ClipLibrary(JSON.parse(readFileSync(`${PEOPLE}clips.json`, 'utf8')), buffer(`${PEOPLE}clips.bin`));
  return clips;
}

/** Parse a body straight from disk. The people GLBs carry no images, so no DOM is needed. */
export async function loadModel(name: string): Promise<PersonModel> {
  const gltf = await new GLTFLoader().parseAsync(buffer(`${PEOPLE}${name}.glb`), '');
  return { name, scene: gltf.scene as Group };
}

export async function loadPerson(name = 'noor', style: 'f' | 'm' = 'f'): Promise<Person> {
  return new Person(await loadModel(name), loadClips(), style);
}
