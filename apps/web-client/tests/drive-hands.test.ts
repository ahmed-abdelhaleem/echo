import { describe, expect, it } from 'vitest';
import { REACH, REST, shuffle } from '../src/drive/car';

const fresh = () => ({ L: { a: REST.L, move: 0, from: 0, to: 0 }, R: { a: REST.R, move: 0, from: 0, to: 0 } });

describe('hands on the wheel', () => {
  it('goes hand over hand on a long turn: never both hands off, never far past their side', () => {
    const hands = fresh();
    let wheel = 0;
    let moves = 0;
    let wasMoving = false;
    for (let i = 0; i < 120; i++) {
      const turn = 2.6 / 120;
      wheel += turn;
      shuffle(hands, turn, wheel, 1 / 60);
      expect(hands.L.move > 0 && hands.R.move > 0).toBe(false);
      for (const s of ['L', 'R'] as const) if (hands[s].move === 0) expect(Math.abs(hands[s].a - REST[s])).toBeLessThan(REACH + 0.45);
      const moving = hands.L.move > 0 || hands.R.move > 0;
      if (moving && !wasMoving) moves++;
      wasMoving = moving;
    }
    expect(moves).toBeGreaterThanOrEqual(2);
  });

  it('holds still on a small correction and comes back to quarter to three', () => {
    const hands = fresh();
    shuffle(hands, 0.3, 0.3, 1 / 60);
    expect(hands.L.move).toBe(0);
    expect(hands.L.a).toBeCloseTo(REST.L + 0.3);
    shuffle(hands, -0.3, 0, 1 / 60);
    expect(hands.L.a).toBeCloseTo(REST.L);
  });
});
