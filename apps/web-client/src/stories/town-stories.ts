import type { MomentBuilder } from '../play/moment';
import { bench } from './bench';
import { breakdown } from './breakdown';
import { chain } from './chain';
import { crossingElder } from './crossing-elder';
import { deliveries } from './deliveries';
import { fire } from './fire';
import { footballStory } from './football';
import { lateBaker } from './late-baker';
import { layby } from './layby';
import { lift } from './lift';
import { lostChild } from './lost-child';
import { photo } from './photo';
import { queue } from './queue';
import { scrape } from './scrape';
import { wallet } from './wallet';

/** Written for the open town. Each one's id is its file name. */
export const townStories: MomentBuilder[] = [wallet, lostChild, footballStory, crossingElder, photo, queue, lift, bench, chain, scrape, lateBaker, deliveries, breakdown, fire, layby];
