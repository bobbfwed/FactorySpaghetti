// The game's texts use American spelling (the owner, 2026-12-29). Reads every string of the source
// that has words in it; comments and names in the code may be spelled either way.

import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const BRITISH = /colour|favour|neighbour|behaviour|honour|centred?\b|\bgrey|recognis|organis|realis|catalogue|cancelled|cancelling|travelled|travelling|afterwards|towards|anticlockwise|whilst|learnt|judgement/i;
/** Not shown to players: shader code, the details of a damaged file, a look's description for the design viewer. */
const NOT_TEXT = /table[\\/]portal\.ts|session[\\/](save|replay)\.ts|themes[\\/]\w+[\\/]index\.ts/;

function texts(file: string): string[] {
  const out: string[] = [];
  const visit = (n: ts.Node): void => {
    if ((ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n)) && /\S\s+\S/.test(n.text)) out.push(n.text);
    ts.forEachChild(n, visit);
  };
  visit(ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest));
  return out;
}

describe('the texts of the game', () => {
  it('use American spelling', () => {
    const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.ts') && !f.includes('__tests__') && !NOT_TEXT.test(f));
    expect(files.length).toBeGreaterThan(200);
    const found = files.flatMap(f => texts(resolve(SRC, f)).filter(t => BRITISH.test(t)).map(t => `${f}: ${t.slice(0, 120)}`));
    expect(found).toEqual([]);
  }, 30_000);
});
