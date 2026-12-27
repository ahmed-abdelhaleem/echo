import { Color, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { plain, type Kit, type Surface } from '../world/kit';
import type { TownBuild } from './town-build';
import { BUILT, grassGrowth, patch, terrain, terrainHeight, tint } from './town-land-ground';
import { averageColour, grass as blades } from './town-land-grass';
import { park, parkGrass } from './town-land-park';
import { pavementSlots, streetLamps, treeBlockers, treePits, treeSpots } from './town-land-streets';
import { forest } from './town-land-trees';
import { coast } from './town-land-coast';
import { edges } from './town-land-edges';
import { harbour } from './town-land-harbour';
import { farCoast, lampReflections, sea, stillWater } from './town-land-sea';
import { BLOCKS, COURTYARD_LAWN, groundAt, KERB, landHeight, TOWN } from './town-plan';
import { markings, openRoads, paint, townGround } from './town-land-roads';
import { fittings, wearAsphalt } from './town-land-wear';

/** Ground textures downloaded for the town that the Kit's list does not name yet. */
const extra = (kit: Kit, id: Surface, options: Parameters<Kit['surface']>[1]): Promise<MeshStandardMaterial> => kit.surface(id, options);

/** A private copy, so changing how it draws never touches the same surface somewhere else. */
const own = (m: MeshStandardMaterial, name: string): MeshStandardMaterial => { const c = m.clone(); c.name = name; return c; };

/** Ground, roads, shore, sea, pier, park and headland. */
export async function land(c: TownBuild): Promise<void> {
  const { kit } = c;
  const [asphalt, paving, promenade, setts, yard, kerb, grass, rock, gravel, wall, coping, deckA, deckB, timber, concrete, whitewash, boulder] = await Promise.all([
    kit.surface('asphalt_02', { size: 3.2, color: 0x8a8a8c, env: 0.3 }),
    kit.surface('concrete_pavement_02', { size: 1.8, color: 0xa29e98, env: 0.25 }),
    kit.surface('concrete_pavement_02', { size: 3.1, color: 0xb9ae9c, env: 0.25 }),
    extra(kit, 'cobblestone_square', { size: 2.2, color: 0xc8bba8, env: 0.25 }),
    kit.surface('concrete_pavement_02', { size: 5.5, color: 0x9c9a94, env: 0.2, grey: true }),
    kit.surface('concrete_pavement_02', { size: 0.7, color: 0xb2b0ab, env: 0.3, grey: true }),
    extra(kit, 'leafy_grass', {}),
    extra(kit, 'dark_rock', {}),
    extra(kit, 'gravel_floor', {}),
    kit.surface('red_brick_03', { size: 2.8, color: 0x9a948a, grey: true, env: 0.2 }),
    kit.surface('concrete_pavement_02', { size: 0.9, color: 0xb8b4ac, grey: true, env: 0.25 }),
    kit.surface('wood_floor_worn', { size: 1.6, color: 0xb9a58c, env: 0.2 }),
    kit.surface('wood_floor_worn', { size: 1.6, color: 0x9c8a74, env: 0.2 }),
    kit.surface('dark_wood', { size: 1.2, color: 0x7d6a58, env: 0.2 }),
    kit.surface('concrete_pavement_02', { size: 4, color: 0x8f8b84, grey: true, env: 0.2 }),
    kit.surface('painted_plaster_wall', { size: 2.4, color: 0xf2efe6, grey: true, normal: 0.6 }),
    extra(kit, 'dark_rock', { size: 2.2, color: 0xb0a89c }),
  ]);
  const road = own(asphalt, 'town asphalt');
  // The asphalt photo is very dark; weathered tarmac in low sun is a mid grey, not a black band.
  road.color.setRGB(1.5, 1.48, 1.44);
  // After dark it has rained a little: darker, and glossy where the lamps catch it.
  const dry = road.roughness;
  // Tyre tracks, gutters, patches, and puddles after dark (town-land-wear).
  const puddles = wearAsphalt(road);
  c.tints.push({ apply: (hour) => {
    const wet = hour === 'golden' ? 0 : hour === 'night' ? 0.6 : 0.85;
    road.color.setRGB(1.5, 1.48, 1.44).multiplyScalar(1 - wet * 0.45);
    road.roughness = dry * (1 - wet * 0.35);
    puddles(hour);
  } });
  Object.assign(road, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  const ground = terrain({ grass: grass.map!, grassNormal: grass.normalMap!, rock: rock.map!, gravel: gravel.map! });
  for (const m of ground) c.scene.add(m);
  townGround(c.fixed, { asphalt: road, paving, promenade, setts, yard, kerb });
  openRoads(c.fixed, road);
  markings(c.fixed, paint(0xe4e2da));
  fittings(c.fixed);

  const water = sea();
  c.scene.add(water.mesh);
  c.ticks.push((_dt, _now, camera) => water.follow(camera));
  const far = farCoast();
  c.scene.add(far.land);
  for (let i = 0; i < far.lights.length; i += 3) c.lamps.push({ at: new Vector3(far.lights[i], far.lights[i + 1], far.lights[i + 2]), color: 0xffc98a, power: 60, reach: 1 });
  const iron = plain(0x1f2a26, 0.45, 0.6);
  harbour(c, { wall, coping, deck: [deckA, deckB], timber, iron, concrete });

  const pathGravel = own(gravel, 'path gravel');
  pathGravel.color.set(0xc9b9a0);
  for (const t of [pathGravel.map!, pathGravel.normalMap!, pathGravel.roughnessMap!]) { t.repeat.set(0.4, 0.4); }
  Object.assign(pathGravel, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  park(c, { lawn: ground[0].material as MeshStandardMaterial, gravel: pathGravel, stone: coping, paint: paint(0xf0efe8), water: stillWater() });
  // The courtyard's square of lawn is the same ground and the same grass as the park's.
  const L = COURTYARD_LAWN;
  const lawnY = groundAt((L.x0 + L.x1) / 2, (L.z0 + L.z1) / 2) + 0.02;
  const courtLawn = new Mesh(patch(L.x0, L.z0, L.x1, L.z1, 0.75, undefined, () => lawnY), ground[0].material as MeshStandardMaterial);
  courtLawn.receiveShadow = true;
  courtLawn.name = 'courtyard lawn';
  c.scene.add(courtLawn);

  const steel = plain(0x9aa0a2, 0.35, 0.85);
  const glass = new MeshStandardMaterial({ name: 'lantern glass', color: 0x9fb4b8, roughness: 0.08, emissive: 0xfff1cc, emissiveIntensity: 0, transparent: true, opacity: 0.55 });
  // The rock photo reflects barely 1% of the light; wet granite is nearer 12%, and shows its
  // shape at dusk.
  const shoreRock = own(boulder, 'shore rock');
  shoreRock.color.setRGB(7.6, 9, 10.6);
  await coast(c, { stone: coping, white: whitewash, rock: shoreRock, iron, wood: timber, steel, glass, concrete });
  const weathered = own(timber, 'weathered wood');
  weathered.color.setRGB(2.3, 2.2, 2.05);
  // Field stone, grey and lichen-pale: the dark rock photo alone read as a black hedge at the edge.
  const fieldStone = own(boulder, 'field stone');
  fieldStone.color.setRGB(2.6, 2.5, 2.25);
  await edges(c, { stone: fieldStone, wood: timber, iron, steel, white: weathered });

  const slots = pavementSlots();
  await streetLamps(c, slots.lamps);
  const shine = lampReflections(c.lamps);
  c.scene.add(shine.mesh);
  c.tints.push({ apply: (hour) => shine.setOn(hour === 'golden' ? 0 : hour === 'night' ? 1 : 0.8) });
  treePits(c, slots.trees);
  const trees = treeSpots(slots.trees);
  forest(c.scene, trees, (x, z) => x > TOWN.x0 - 40 && x < TOWN.x1 + 40 && z > TOWN.z0 - 40 && z < TOWN.z1 + 40);
  treeBlockers(c, trees);
  // The ground shader's own grass colour, so blades rise out of it without an edge.
  const root = averageColour(grass.map!, 0x6f8a3a).multiply(new Color(0.8, 1, 0.68));
  const t = new Color();
  blades(c.scene, (x, z) => {
    if (x > L.x0 + 0.1 && x < L.x1 - 0.1 && z > L.z0 + 0.1 && z < L.z1 - 0.1) return { y: lawnY, grow: 0.8, long: 0, tint: tint(x, z, lawnY, t).setRGB(0.74, 0.97, 0.6) };
    if (inPark(x, z)) {
      const y = landHeight(x, z) + KERB;
      return { y, grow: parkGrass(x, z), long: 0, tint: tint(x, z, y, t) };
    }
    if (x > BUILT.x0 && x < BUILT.x1 && z > BUILT.z0 && z < BUILT.z1) return { y: 0, grow: 0, long: 0, tint: t };
    const y = terrainHeight(x, z);
    // Verges near town are cut; up on the hills and the headland it is left long.
    return { y, grow: grassGrowth(x, z), long: Math.min(1, Math.max(0, 0.3 + (y - 2) / 9)), tint: tint(x, z, y, t) };
  }, root);
}

const inPark = (x: number, z: number): boolean => x > BLOCKS.park.x0 && x < BLOCKS.park.x1 && z > BLOCKS.park.z0 && z < BLOCKS.park.z1;
