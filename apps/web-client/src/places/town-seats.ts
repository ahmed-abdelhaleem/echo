import { groundAt } from './town-plan';

/**
 * Every place in town where somebody can sit. The buildings part builds the furniture
 * from these same numbers, so a person seated at (x, y, z) facing `yaw` is on the seat.
 * `y` is the seat height in world metres; yaw 0 faces +Z (south, toward the sea).
 */
export type SeatKind = 'bench' | 'chair' | 'piano' | 'step';
export interface Seat { id: string; x: number; y: number; z: number; yaw: number; kind: SeatKind }

/** A bench seats two; `yaw` is the way a sitter faces. */
export interface BenchSpot { id: string; x: number; z: number; yaw: number }

export const BENCH_SEAT = 0.45;
export const CHAIR_SEAT = 0.46;

export const BENCHES: BenchSpot[] = [
  // Harbour front, facing the water; the pier foot (x -22.5..-17.5) stays clear.
  { id: 'prom-1', x: -104, z: 59.8, yaw: 0 }, { id: 'prom-2', x: -78, z: 59.8, yaw: 0 }, { id: 'prom-3', x: -50, z: 59.8, yaw: 0 },
  { id: 'prom-4', x: -30, z: 59.8, yaw: 0 }, { id: 'prom-5', x: -8, z: 59.8, yaw: 0 }, { id: 'prom-6', x: 18, z: 59.8, yaw: 0 },
  { id: 'prom-7', x: 44, z: 59.8, yaw: 0 }, { id: 'prom-8', x: 70, z: 59.8, yaw: 0 }, { id: 'prom-9', x: 92, z: 59.8, yaw: 0 },
  // Market square, either side of the fountain.
  { id: 'fountain-w', x: 21.6, z: 28, yaw: Math.PI / 2 }, { id: 'fountain-e', x: 34.4, z: 28, yaw: -Math.PI / 2 },
  // Park: the bench at SPOTS.parkBench looks north over the pitch; two face the bandstand.
  { id: 'park-1', x: -22, z: 22.9, yaw: Math.PI }, { id: 'park-2', x: -36.6, z: 36.4, yaw: Math.PI / 2 },
  { id: 'park-3', x: -19.4, z: 36.4, yaw: -Math.PI / 2 }, { id: 'park-4', x: -5.2, z: 30, yaw: -Math.PI / 2 },
  { id: 'park-5', x: -52.2, z: 16, yaw: Math.PI / 2 },
  // Apartment courtyard.
  { id: 'court-1', x: -28, z: -21.2, yaw: Math.PI },
];

/** Café terrace tables in the market's north-east corner; two chairs each, east and west. */
export const TERRACE_TABLES: { x: number; z: number }[] = [
  { x: 35.6, z: 12.9 }, { x: 40.4, z: 12.9 }, { x: 45.2, z: 12.9 }, { x: 50, z: 12.9 }, { x: 38, z: 15.6 }, { x: 49.8, z: 15.9 },
];
export const CHAIR_GAP = 0.72;

/** The street piano: keys face south toward the bench, the player sits facing north. */
export const PIANO = { x: 14, z: 29.45, benchZ: 30.45 };

const seatY = (x: number, z: number, h: number): number => +(groundAt(x, z) + h).toFixed(3);

function list(): Seat[] {
  const out: Seat[] = [];
  for (const b of BENCHES) {
    const rx = -Math.cos(b.yaw);
    const rz = Math.sin(b.yaw);
    for (const [k, s] of [['a', -0.42], ['b', 0.42]] as const) {
      const x = +(b.x + rx * s).toFixed(3);
      const z = +(b.z + rz * s).toFixed(3);
      out.push({ id: `${b.id}${k}`, x, y: seatY(x, z, BENCH_SEAT), z, yaw: b.yaw, kind: 'bench' });
    }
  }
  TERRACE_TABLES.forEach((t, i) => {
    out.push({ id: `terrace-${i}w`, x: t.x - CHAIR_GAP, y: seatY(t.x - CHAIR_GAP, t.z, CHAIR_SEAT), z: t.z, yaw: Math.PI / 2, kind: 'chair' });
    out.push({ id: `terrace-${i}e`, x: t.x + CHAIR_GAP, y: seatY(t.x + CHAIR_GAP, t.z, CHAIR_SEAT), z: t.z, yaw: -Math.PI / 2, kind: 'chair' });
  });
  out.push({ id: 'piano', x: PIANO.x, y: seatY(PIANO.x, PIANO.benchZ, 0.48), z: PIANO.benchZ, yaw: Math.PI, kind: 'piano' });
  return out;
}

export const SEATS: Seat[] = list();

/** Seats kept free for somebody, by seat id; a count, so two claims on one seat both hold. */
const claims = new Map<string, number>();

/**
 * Keep a seat free (`on`) or let it go again. Stories, sitting down and the piano call
 * this; townspeople never choose a kept seat, and anyone already on it gets up and goes.
 * A bench id (e.g. 'prom-3') keeps both its seats.
 */
export function reserveSeat(id: string, on: boolean): void {
  const ids = SEATS.some((s) => s.id === id) ? [id] : [`${id}a`, `${id}b`].filter((k) => SEATS.some((s) => s.id === k));
  for (const k of ids) {
    const n = (claims.get(k) ?? 0) + (on ? 1 : -1);
    if (n > 0) claims.set(k, n); else claims.delete(k);
  }
}

/** Is somebody keeping this seat? */
export const seatReserved = (id: string): boolean => claims.has(id);

/** Every claim let go, for a fresh start of the evening. */
export function freeAllSeats(): void { claims.clear(); }
