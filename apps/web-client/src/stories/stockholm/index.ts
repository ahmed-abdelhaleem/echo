import type { MomentBuilder } from '../../play/moment';
import { secondBox } from './box';
import { cordon } from './cordon';
import { boatRide } from './ferry';
import { fika } from './fika';
import { herHat } from './hat';
import { crates, glogg } from './hut';
import { practice } from './practice';
import { slip } from './slip';
import { swish } from './swish';
import { fire, picture, skates, sled, snowball } from './things';
import { darkWindow } from './window';

/**
 * The moments and things to do of Gamla stan (design 3.3, 3.4), in the order they are built.
 * The boat comes before sth-box: both use the one winter boat and its deckhand (ferry.ts).
 */
export const stories: readonly MomentBuilder[] = [
  // Low Sun: the day's thread, then the lanes, the market and the quay.
  crates, cordon, swish, fika, boatRide, secondBox,
  // Blue Hour and Snow Light.
  slip, herHat, practice, darkWindow,
  // Things to do.
  glogg, fire, snowball, sled, skates, picture,
];
