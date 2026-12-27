import type { TownBuild } from './town-build';
import { Batch, palette } from './town-buildings-kit';
import { terraces } from './town-buildings-terraces';
import { apartments } from './town-buildings-apartments';
import { shops } from './town-shops';
import { bandstand, benches, market } from './town-market';
import { yard } from './town-buildings-yard';
import { streetFurniture } from './town-buildings-street';
import { streetProps } from './town-buildings-props';

/** Houses, shops, the market square and everything standing on the pavements. */
export async function buildings(c: TownBuild): Promise<void> {
  const p = await palette(c);
  const batch = new Batch(p);
  terraces(c, batch);
  await apartments(c, batch);
  await shops(c, batch);
  await market(c, batch);
  bandstand(c, batch);
  benches(c, batch);
  yard(c, batch);
  streetFurniture(c, batch);
  streetProps(c, batch);
  batch.finish(c);
}
