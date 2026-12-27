import type { MomentBuilder } from '../../play/moment';
import { apology } from './apology';
import { pourTea, stay } from './camp';
import { cart } from './cart';
import { dates } from './dates';
import { football, sit } from './more';
import { sign } from './sign';
import { tea } from './tea';
import { channel, donkeyDate, pictures, stars, thoughts } from './things';
import { words } from './words';

/** The people's moments of Omar's day (design 2.3), in the order the day meets them. */
export const moments: readonly MomentBuilder[] = [
  // Morning.
  dates, words,
  // Afternoon.
  tea, apology, sign,
  // Night.
  cart, stay,
];

/** Things to do (design 2.4), as often as one likes and never told back. */
export const things: readonly MomentBuilder[] = [channel, pourTea, stars, donkeyDate, pictures, thoughts, sit, football];

export const stories: readonly MomentBuilder[] = [...moments, ...things];
