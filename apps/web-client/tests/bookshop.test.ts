import { CanvasTexture, Group, Matrix4, Quaternion, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BOOK_SIZE, BookMass, bookHold, fillRow, PROUD_BOOK, type Row } from '../src/places/bookshop-props';
import { Handling } from '../src/play/handling';
import { Item } from '../src/play/item';
import { Timeline } from '../src/play/timeline';
import { Walker } from '../src/play/walker';
import { CollisionWorld } from '../src/world/collision';
import { seeded } from '../src/world/models';
import { loadPerson } from './support/body';

const DT = 1 / 60;

/** The atlas is only referenced by the material; no canvas is needed to count books. */
const ATLAS = new CanvasTexture(undefined as unknown as HTMLCanvasElement);
const ROW: Row = { x0: -0.5, x1: 0.5, y: 0.12, front: -0.02, depth: 0.29, clear: 0.33 };

function fill(seed: number, row: Row = ROW): BookMass {
  const books = new BookMass();
  fillRow(books, row, new Matrix4(), seeded(seed));
  return books;
}

describe('bookshop shelves', () => {
  it('fills a shelf the same way every time for the same seed', () => {
    const a = fill(3).mesh(ATLAS).geometry.attributes.position.array;
    const b = fill(3).mesh(ATLAS).geometry.attributes.position.array;
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  it('keeps every book on its shelf, under the next one and inside the bay', () => {
    for (let seed = 1; seed < 20; seed++) {
      const g = fill(seed).mesh(ATLAS).geometry;
      g.computeBoundingBox();
      const box = g.boundingBox!;
      expect(box.min.x).toBeGreaterThan(ROW.x0 - 0.02);
      expect(box.max.x).toBeLessThan(ROW.x1 + 0.02);
      expect(box.min.y).toBeGreaterThan(ROW.y - 0.005);
      expect(box.max.y).toBeLessThan(ROW.y + ROW.clear + 0.005);
      expect(box.max.z).toBeLessThan(ROW.front + 0.06);
    }
  });

  it('packs a metre of shelf with a believable number of books, and leaves skipped gaps empty', () => {
    const books = fill(7);
    expect(books.count).toBeGreaterThan(18);
    expect(books.count).toBeLessThan(60);
    const gap = fill(7, { ...ROW, skip: [[-0.1, 0.1]] }).mesh(ATLAS).geometry.attributes.position;
    let inside = 0;
    for (let i = 0; i < gap.count; i++) if (Math.abs(gap.getX(i)) < 0.08) inside++;
    expect(inside).toBe(0);
  });
});

describe('taking the proud book off the shelf', () => {
  /**
   * The shelf face is the plane x = 0 with the shelf behind it (x > 0); the book's place is cut
   * PROUD_BOOK.gap along the shelf, between its neighbours, on the board at y = 1.17. A body at
   * a working stand facing the shelf takes it, holds it to read, and puts it back.
   */
  it('draws it straight out for its depth before turning it, and back in the same way: no corner passes the uprights or neighbours', async () => {
    const person = await loadPerson('noor', 'f');
    const time = new Timeline();
    const scene = new Scene();
    const BOARD = 1.17;
    const [w, h] = BOOK_SIZE;
    person.place(-0.36, -0.09, Math.PI / 2);
    const world = new CollisionWorld({ x0: -3, x1: 3, z0: -3, z1: 3 });
    world.box('shelf', 0.17, 0, 0.34, 3, { y1: 2.4 });
    const walker = new Walker(person, world);
    const hands = new Handling(person, time);
    hands.reset();
    const object = new Group();
    object.position.set(w / 2 - PROUD_BOOK.proud, BOARD + h / 2, 0);
    scene.add(object, person.object);
    const item = new Item({ id: 'book', object, ...bookHold(), pull: new Vector3(-PROUD_BOOK.pull, 0, 0) });
    const shape = bookHold().shape;
    if (shape?.kind !== 'box') throw new Error('the book is held as a box');
    const lo = new Vector3(...shape.min);
    const hi = new Vector3(...shape.max);
    const corner = new Vector3();
    const restQ = object.quaternion.clone();
    const q = new Quaternion();
    let worst = { side: 0, below: 0, turnInside: 0, inside: 0 };
    const watch = (): void => {
      let inside = false;
      for (let i = 0; i < 8; i++) {
        corner.set(i & 1 ? hi.x : lo.x, i & 2 ? hi.y : lo.y, i & 4 ? hi.z : lo.z).applyMatrix4(object.matrixWorld);
        if (corner.x <= 0.002) continue;
        inside = true;
        worst.side = Math.max(worst.side, PROUD_BOOK.gap[0] - corner.z, corner.z - PROUD_BOOK.gap[1]);
        worst.below = Math.max(worst.below, BOARD - corner.y);
      }
      if (inside) {
        worst.inside++;
        worst.turnInside = Math.max(worst.turnInside, object.getWorldQuaternion(q).angleTo(restQ));
      }
    };
    const frame = (): void => { time.update(DT); walker.follow(DT); hands.beforeBody(DT); person.update(DT); hands.afterBody(DT); watch(); };
    const settle = async <T>(p: Promise<T>): Promise<T> => {
      let done = false;
      let value: T | undefined;
      void p.then((v) => { done = true; value = v; });
      for (let i = 0; i < 60 * 12 && !done; i++) { frame(); for (let k = 0; k < 8; k++) await Promise.resolve(); }
      expect(done).toBe(true);
      return value as T;
    };
    for (let i = 0; i < 30; i++) frame();
    const report = await settle(hands.pickUp(item));
    expect(report.contactError).toBeLessThan(0.02);
    expect(hands.holding).toBe(true);
    const out = worst;
    // Once in the hand it ends up clear of the shelf, turned to read.
    for (let i = 0; i < 60; i++) frame();
    let front = -Infinity;
    for (let i = 0; i < 8; i++) front = Math.max(front, corner.set(i & 1 ? hi.x : lo.x, i & 2 ? hi.y : lo.y, i & 4 ? hi.z : lo.z).applyMatrix4(object.matrixWorld).x);
    console.info('held, furthest corner', front.toFixed(3), 'body at', person.position.x.toFixed(3));
    expect(front).toBeLessThan(0);
    expect(object.getWorldQuaternion(q).angleTo(restQ)).toBeGreaterThan(0.3);
    worst = { side: 0, below: 0, turnInside: 0, inside: 0 };
    const back = await settle(hands.putDown());
    for (let i = 0; i < 30; i++) frame();
    console.info('proud book out', JSON.stringify(out), 'back', JSON.stringify(worst), 'release', back.releaseError.toFixed(4));
    for (const w of [out, worst]) {
      // It was inside the shelf for a while, every corner stayed between the neighbours and on
      // the board, and it did not turn while any of it was in there.
      expect(w.inside).toBeGreaterThan(10);
      expect(w.side).toBeLessThan(0.002);
      expect(w.below).toBeLessThan(0.002);
      expect(w.turnInside).toBeLessThan(0.01);
    }
    expect(back.releaseError).toBeLessThan(0.005);
    expect(object.getWorldQuaternion(q).angleTo(restQ)).toBeLessThan(1e-3);
  }, 30000);
});
