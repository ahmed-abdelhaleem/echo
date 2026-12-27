import type { MomentBuilder } from '../../play/moment';
import { breadForBaba, planeThePlank } from './baba';
import { boatNobodyOrdered } from './boat';
import { lastThree } from './bracelets';
import { football, juiceStand, kite, pictures, reefThings } from './do';
import { homeWithBaba } from './home';
import { gabersPicture } from './photo';
import { smallSandal } from './sandal';
import { whoGoesHome } from './shift';
import { teaInTheShop } from './tea';
import { outToTheTurtle } from './turtle';
import { wind } from './wind';

/**
 * The moments and activities of Marsa Sadaf (design section 1), in the order they are built.
 * The plank comes first: it lists the day's one Baba, whom the bread and the boat then borrow.
 */
export const stories: readonly MomentBuilder[] = [
  // Morning: the thread, then the quay and the yard.
  planeThePlank, breadForBaba, boatNobodyOrdered, wind,
  // Afternoon.
  gabersPicture, outToTheTurtle, smallSandal,
  // Night.
  teaInTheShop, whoGoesHome, lastThree, homeWithBaba,
  // Things to do.
  reefThings, juiceStand, kite, football, pictures,
];
