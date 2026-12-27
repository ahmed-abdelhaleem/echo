import { describe, expect, it } from 'vitest';
import { benchSeats, SEAT_HEIGHT, seatAt, SeatBook } from '../src/open/seats';

const flat = (): number => 0;
const slope = (x: number): number => x * 0.1;

describe('seat book', () => {
  it('puts two places on a bench, a sitter either side of the middle, at seat height over the ground', () => {
    const [a, b] = benchSeats({ id: 'b1', x: 10, z: 4, yaw: 0 }, slope);
    expect([a.id, b.id]).toEqual(['b1a', 'b1b']);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeCloseTo(0.84, 3);
    // Facing +Z, the two sit side by side along x.
    expect(a.z).toBeCloseTo(4, 6);
    expect(a.y).toBeCloseTo(slope(a.x) + SEAT_HEIGHT.bench, 3);
    expect(a.group).toBe('b1');
  });

  it('keeps a whole bench or one seat, counts claims, and lets go only when all are let go', () => {
    const book = new SeatBook([...benchSeats({ id: 'b1', x: 0, z: 0, yaw: 0 }, flat), seatAt('step', 5, 5, 0, 'step', flat)]);
    book.reserve('b1', true);
    expect(book.reserved('b1a') && book.reserved('b1b')).toBe(true);
    book.reserve('b1a', true);
    book.reserve('b1', false);
    expect(book.reserved('b1a')).toBe(true);
    expect(book.reserved('b1b')).toBe(false);
    book.reserve('b1a', false);
    expect(book.reserved('b1')).toBe(false);
    expect(() => book.reserve('nowhere', true)).toThrow();
  });

  it('seats one at a time, never on a kept seat, and asks a sitter to leave when it is kept', () => {
    const book = new SeatBook(benchSeats({ id: 'b1', x: 0, z: 0, yaw: 0 }, flat));
    expect(book.take('b1a', 'ali')).toBe(true);
    expect(book.take('b1a', 'omar')).toBe(false);
    expect(book.who('b1a')).toBe('ali');
    expect(book.isFree('b1a')).toBe(false);
    expect(book.mustLeave('b1a', 'ali')).toBe(false);
    book.reserve('b1', true);
    expect(book.mustLeave('b1a', 'ali')).toBe(true);
    expect(book.take('b1b', 'omar')).toBe(false);
    book.leave('b1a', 'omar');
    expect(book.who('b1a')).toBe('ali');
    book.leave('b1a', 'ali');
    expect(book.who('b1a')).toBeNull();
    book.clear();
    expect(book.isFree('b1a') && book.isFree('b1b')).toBe(true);
  });

  it('finds free seats nearest first, of a kind if asked', () => {
    const book = new SeatBook([seatAt('far', 9, 0, 0, 'chair', flat), seatAt('near', 2, 0, 0, 'chair', flat), seatAt('wall', 1, 0, 0, 'wall', flat)]);
    expect(book.near(0, 0, 10).map((s) => s.id)).toEqual(['wall', 'near', 'far']);
    expect(book.near(0, 0, 10, 'chair').map((s) => s.id)).toEqual(['near', 'far']);
    book.take('near', 'x');
    expect(book.near(0, 0, 5).map((s) => s.id)).toEqual(['wall']);
  });

  it('refuses two seats of one name', () => {
    expect(() => new SeatBook([seatAt('a', 0, 0, 0, 'chair', flat), seatAt('a', 1, 0, 0, 'chair', flat)])).toThrow();
  });

  it('gives a seated pose with hips over the seat and feet flat on the ground in front', () => {
    const book = new SeatBook([seatAt('c', 3, 4, Math.PI / 2, 'chair', slope)]);
    const pose = book.pose('c', slope, 'm_sit_chair_idle_neutral_01');
    expect(pose.hip.y).toBeCloseTo(slope(3) + SEAT_HEIGHT.chair + 0.1, 3);
    expect(pose.yaw).toBeCloseTo(Math.PI / 2, 6);
    // Facing +X: both feet ahead in x, a hip's width apart in z, on the sloping ground.
    for (const f of [pose.feet!.L, pose.feet!.R]) {
      expect(f.x).toBeGreaterThan(3.3);
      expect(f.y).toBeCloseTo(slope(f.x) + 0.085, 3);
    }
    // A chair with a clip takes the shared fitted pose (open/seat-pose.ts): feet 0.24 apart.
    expect(Math.abs(pose.feet!.L.z - pose.feet!.R.z)).toBeCloseTo(0.24, 3);
  });

  it('starts clean each time a place is built: nothing kept between two books', () => {
    const seats = benchSeats({ id: 'b1', x: 0, z: 0, yaw: 0 }, flat);
    const first = new SeatBook(seats);
    first.reserve('b1', true);
    first.take('b1a', 'x');
    const second = new SeatBook(seats);
    expect(second.isFree('b1a') && second.isFree('b1b')).toBe(true);
  });
});
