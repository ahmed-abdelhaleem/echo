import type { MomentBuilder } from '../play/moment';
import { berk } from './berk';
import { busker } from './busker';
import { couple } from './couple';
import { goodnight } from './goodnight';
import { maraThursday } from './mara-thursday';
import { mother } from './mother';
import { reader } from './reader';
import { voiceNote } from './voice-note';
import { volunteers } from './volunteers';

/** Told with the approved words of season 1. Each story's id is its file name. */
export const season: MomentBuilder[] = [busker, berk, couple, maraThursday, mother, reader, volunteers, voiceNote, goodnight];
