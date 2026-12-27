import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { filesUnder, NEW_FOLDERS, parse } from './support/source';

/**
 * Architecture 3.7, rule 1: the new folders keep no state in a module. Two places are never
 * alive together, but one may be built, thrown away and built again in the same page, and
 * whatever a module kept from the first time would still be there the second time.
 *
 * Forbidden at the top level of a file: `let` and `var`, and a `const` holding a `Map`, a
 * `Set`, an array or an object that the file writes to. A `WeakMap` or `WeakSet` is allowed:
 * what it keeps is tied to an object of the place and goes with it (open/roads.ts).
 */
const WRITES = ['push', 'pop', 'shift', 'unshift', 'splice', 'sort', 'reverse', 'fill', 'copyWithin', 'set', 'add', 'delete', 'clear'];

function unwrap(e: ts.Expression): ts.Expression[] {
  if (ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e)) return unwrap(e.expression);
  if (ts.isConditionalExpression(e)) return [...unwrap(e.whenTrue), ...unwrap(e.whenFalse)];
  return [e];
}

/** Top-level names bound to something that can be changed in place. */
function collections(source: ts.SourceFile): Map<string, string> {
  const found = new Map<string, string>();
  for (const s of source.statements) {
    if (!ts.isVariableStatement(s)) continue;
    for (const d of s.declarationList.declarations) {
      if (!ts.isIdentifier(d.name) || !d.initializer) continue;
      for (const e of unwrap(d.initializer)) {
        if (ts.isArrayLiteralExpression(e)) found.set(d.name.text, 'an array');
        else if (ts.isObjectLiteralExpression(e)) found.set(d.name.text, 'an object');
        else if (ts.isNewExpression(e) && ts.isIdentifier(e.expression) && (e.expression.text === 'Map' || e.expression.text === 'Set')) found.set(d.name.text, `a ${e.expression.text}`);
      }
    }
  }
  return found;
}

/** The name at the root of `a.b[c].d`. */
function root(e: ts.Expression): string | null {
  let x = e;
  while (ts.isPropertyAccessExpression(x) || ts.isElementAccessExpression(x) || ts.isNonNullExpression(x) || ts.isParenthesizedExpression(x)) x = x.expression;
  return ts.isIdentifier(x) ? x.text : null;
}

export function moduleState(file: string, text?: string): string[] {
  const source = parse(file, text);
  const problems: string[] = [];
  const line = (n: ts.Node): number => source.getLineAndCharacterOfPosition(n.getStart()).line + 1;
  for (const s of source.statements) {
    if (ts.isVariableStatement(s) && !(s.declarationList.flags & ts.NodeFlags.Const) && !s.modifiers?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)) {
      problems.push(`${file}:${line(s)} top-level ${s.declarationList.flags & ts.NodeFlags.Let ? 'let' : 'var'} "${s.declarationList.declarations.map((d) => d.name.getText()).join(', ')}"`);
    }
  }
  const held = collections(source);
  const written = (name: string | null, n: ts.Node, how: string): void => {
    if (name && held.has(name)) problems.push(`${file}:${line(n)} ${held.get(name)} kept in the module ("${name}") is ${how}`);
  };
  const visit = (n: ts.Node): void => {
    if (ts.isBinaryExpression(n) && n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && n.operatorToken.kind <= ts.SyntaxKind.LastAssignment
      && (ts.isPropertyAccessExpression(n.left) || ts.isElementAccessExpression(n.left))) written(root(n.left), n, 'assigned into');
    else if ((ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) && (n.operator === ts.SyntaxKind.PlusPlusToken || n.operator === ts.SyntaxKind.MinusMinusToken)
      && (ts.isPropertyAccessExpression(n.operand) || ts.isElementAccessExpression(n.operand))) written(root(n.operand), n, 'counted in');
    else if (ts.isDeleteExpression(n)) written(root(n.expression), n, 'deleted from');
    else if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const target = n.expression.expression;
      // `list.push(x)` on the collection itself; `Object.assign(TABLE, …)`.
      if (WRITES.includes(n.expression.name.text) && ts.isIdentifier(target)) written(target.text, n, `changed with .${n.expression.name.text}()`);
      if (ts.isIdentifier(target) && target.text === 'Object' && n.expression.name.text === 'assign' && n.arguments[0]) written(root(n.arguments[0]), n, 'changed with Object.assign');
    }
    ts.forEachChild(n, visit);
  };
  visit(source);
  return problems;
}

describe('no state in the modules of new places and shared systems', () => {
  it('catches what it is meant to catch', () => {
    const bad = `
      let count = 0;
      var old = 1;
      const seen = new Set<string>();
      const cache = new Map<string, number>();
      const list: number[] = [];
      const table = {} as Record<string, number>;
      const nested = { a: { b: 1 } };
      export function f(k: string): void { seen.add(k); cache.set(k, 1); list.push(1); table[k] = 2; nested.a.b++; delete table[k]; Object.assign(table, { z: 1 }); list.length = 0; }
    `;
    const found = moduleState('open/example.ts', bad);
    for (const part of ['top-level let "count"', 'top-level var "old"', '"seen") is changed with .add()', '"cache") is changed with .set()', '"list") is changed with .push()',
      '"table") is assigned into', '"nested") is counted in', '"table") is deleted from', '"table") is changed with Object.assign', '"list") is assigned into']) {
      expect(found.some((p) => p.includes(part)), part).toBe(true);
    }
  });

  it('allows constants, lookups that are only read, weak caches and state inside functions and classes', () => {
    const good = `
      const SIZE = 45;
      const KINDS = ['a', 'b'] as const;
      const LOOKUP = new Set(['x', 'y']);
      const TABLE = { sand: 1, snow: 2 } satisfies Record<string, number>;
      const lines = new WeakMap<object, number[]>();
      const v = new Vector3();
      export function f(road: object): number {
        let n = 0;
        const local: number[] = [];
        local.push(SIZE);
        const mine = new Map<string, number>();
        mine.set('a', 1);
        lines.set(road, local);
        const copy = { ...TABLE };
        copy.sand = 3;
        return n + KINDS.length + (LOOKUP.has('x') ? 1 : 0) + mine.size;
      }
      export class C { private readonly items: number[] = []; add(x: number): void { this.items.push(x); } }
    `;
    expect(moduleState('open/example.ts', good)).toEqual([]);
  });

  it('holds in every file of the new folders', () => {
    const files = NEW_FOLDERS.flatMap(filesUnder);
    // The engine's own files are there from the start, so an empty list would mean the search is broken.
    for (const f of ['open/build.ts', 'open/dispose.ts', 'open/patch.ts', 'open/roads.ts', 'journeys/siwa.ts', 'places/siwa/index.ts', 'stories/siwa/index.ts']) expect(files).toContain(f);
    expect(files.flatMap((f) => moduleState(f))).toEqual([]);
  });
});
