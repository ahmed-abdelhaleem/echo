import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export const SRC = fileURLToPath(new URL('../../src/', import.meta.url));

/** The folders new places and the systems they share live in: the rules of architecture 3.7 hold there. */
export const NEW_FOLDERS = [
  'open', 'motion', 'journeys', 'stories/shared',
  'places/redsea', 'places/siwa', 'places/stockholm', 'stories/redsea', 'stories/siwa', 'stories/stockholm',
];

/** Every .ts file under a folder of src, as paths relative to src with forward slashes. */
export function filesUnder(folder: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    let names: string[];
    try { names = readdirSync(dir); } catch { return; }
    for (const n of names.sort()) {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (n.endsWith('.ts') && !n.endsWith('.d.ts')) out.push(relative(SRC, p).split('\\').join('/'));
    }
  };
  walk(join(SRC, folder));
  return out;
}

export const parse = (file: string, text = readFileSync(join(SRC, file), 'utf8')): ts.SourceFile =>
  ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);

/** Every module a file names: imports, re-exports and `import()`; relative ones as paths from src without extension. */
export function importsOf(file: string, source = parse(file)): string[] {
  const out: string[] = [];
  const add = (spec: string): void => {
    if (!spec.startsWith('.')) { out.push(spec); return; }
    out.push(relative(SRC, resolve(join(SRC, file), '..', spec)).split('\\').join('/').replace(/\.ts$/, ''));
  };
  const visit = (n: ts.Node): void => {
    if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) add(n.moduleSpecifier.text);
    else if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && n.arguments[0] && ts.isStringLiteral(n.arguments[0])) add(n.arguments[0].text);
    ts.forEachChild(n, visit);
  };
  visit(source);
  return out;
}
