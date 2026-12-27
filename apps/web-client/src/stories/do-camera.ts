import { groundAt, SPOTS } from '../places/town-plan';
import type { Moment } from '../play/moment';
import type { StoryContext } from './common';
import { keys } from './do-keys';
import { CAMERA_HELP, cameraActivity, keep as keepNewest, nearestSpot } from './shared/camera';

export { CAMERA_HELP };

/**
 * Pictures taken on the journey being played, small JPEG data URLs, oldest first. The ending
 * shows them. The game hands over each journey's own list with `useAlbum`; until it does,
 * this one is Harbor's.
 */
let pictures: string[] = [];
export const ALBUM_SIZE = 12;
export function album(): string[] { return pictures.slice(); }
/** A new evening starts with an empty album. Only the list in use is emptied. */
export function clearAlbum(): void { pictures.length = 0; }
/** Take pictures into this list from now on, and read `album()` from it: one per journey, kept by the game. */
export function useAlbum(list: string[]): void { pictures = list; }
/** Keep a picture in the album in use: for the other places' cameras. */
export function keepPicture(url: string): void { keepNewest(pictures, url, ALBUM_SIZE); }
/** Keep the newest pictures, at most ALBUM_SIZE. */
export function keep(list: string[], url: string, size = ALBUM_SIZE): void { keepNewest(list, url, size); }

/** Places that ask for a picture. Anywhere else the phone stays in the pocket. */
export const VIEWS = [
  { id: 'viewpoint', x: SPOTS.viewpoint.x, z: SPOTS.viewpoint.z, r: 9, yaw: 0 },
  { id: 'pier', x: SPOTS.pierHead.x, z: SPOTS.pierHead.z, r: 8, yaw: 0 },
  { id: 'lighthouse', x: SPOTS.lighthouseCarPark.x + 3, z: SPOTS.lighthouseCarPark.z + 8, r: 10, yaw: 0.4 },
  { id: 'fountain', x: SPOTS.fountain.x, z: SPOTS.fountain.z, r: 6, yaw: 0 },
] as const;

export function nearestView(x: number, z: number): (typeof VIEWS)[number] | null { return nearestSpot(VIEWS, x, z); }

/** Noor's phone camera at the places that ask for it: frame, zoom, take a picture, keep it. The working is stories/shared/camera's. */
export function camera(c: StoryContext): Moment {
  return cameraActivity(c, {
    spots: VIEWS, ground: groundAt, keys, keep: keepPicture,
    moment: { id: 'do-camera', title: 'A picture', notice: 'Some places ask to be kept.', beats: ['afternoon', 'evening', 'late'] },
  });
}
