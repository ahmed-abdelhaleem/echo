import type { MomentBuilder } from '../play/moment';
import { beat, clearHour, followHour } from './do-hour';
import { clearPhone } from './phone';
import { football } from './do-ball';
import { camera } from './do-camera';
import { fruit, pocket } from './do-fruit';
import { pianoWithListeners } from './do-piano';
import { sit } from './do-sit';
import { wander } from './do-wander';
import { stones } from './do-stones';
import { feed } from './do-birds';
import { scope } from './do-scope';

/** Small things to do, as often as one likes. None is told back, none is counted. */
export const activities: MomentBuilder[] = [
  async (c) => {
    followHour(c);
    // This one is always built, so it also puts back what Harbor's stories keep in their
    // modules when the town is unloaded. The album is the journey's and is left alone.
    return Object.assign(sit(c, beat), { dispose: () => { clearHour(); clearPhone(); pocket.apple = false; pocket.core = false; } });
  },
  async (c) => stones(c),
  async (c) => football(c),
  pianoWithListeners,
  async (c) => camera(c),
  async (c) => wander(c, beat),
  async (c) => fruit(c),
  async (c) => feed(c),
  async (c) => scope(c),
];

export { album } from './do-camera';

/** Forget what is in the pockets, for a new evening. The pictures are the journey's: `Game.forget`. */
export function forgetEvening(): void {
  pocket.apple = false;
  pocket.core = false;
}
