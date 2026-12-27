import { PARK } from '../places/town-land-park';
import { BLOCKS, groundAt } from '../places/town-plan';
import type { Moment } from '../play/moment';
import type { StoryContext } from './common';
import { ballActivity, kick as kickAt, roll as rollOn, type Ball, type Pitch } from './shared/ball';

export type { Ball };

const P = PARK.pitch;
/** The goal mouth: posts at x = goal ± 2.5 on the line z1, net 1.4 m deep, bar at 2 m. */
export const GOAL = { x: P.goal, z: P.z1, half: 2.5, depth: 1.4, bar: 2 };
const HOME = { x: P.goal + 1.5, z: P.z1 - 9 };

/** The park as the ball knows it: inside its railings, out of the pond, one goal. */
const PITCH: Pitch = {
  area: { x0: BLOCKS.park.x0 + 0.4, x1: BLOCKS.park.x1 - 0.4, z0: BLOCKS.park.z0 + 0.4, z1: BLOCKS.park.z1 - 0.4 },
  goal: GOAL,
  ponds: [PARK.pond],
};

/** One step of the ball in the park. The working is stories/shared/ball's. */
export const roll = (b: Ball, dt: number, floor: number, solid?: (b: Ball) => boolean): 'net' | 'post' | 'ground' | null => rollOn(b, dt, floor, PITCH, solid);

/** A kick toward the park's goal: harder the faster the kicker runs, lofted a little. */
export const kick = (from: { x: number; z: number }, facing: number, speed: number): { vx: number; vy: number; vz: number } => kickAt(from, facing, speed, GOAL);

/** A football on the park pitch. Walk into it to dribble, E to shoot. */
export function football(c: StoryContext): Moment {
  return ballActivity(c, {
    ...PITCH, home: HOME, ground: groundAt,
    // In the afternoon the children have the pitch and their own ball.
    moment: { id: 'do-ball', title: 'A football', notice: 'Somebody left a football by the goal in the park.', beats: ['evening', 'late'] },
  });
}
