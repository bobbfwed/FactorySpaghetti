// Hover looks on tappable game controls only where a pointer can hover (work package E, point 9):
// a phone keeps the :hover look on the last control tapped, so a ring or a raised card there reads
// as "chosen" while something else is. These controls' :hover rules must sit inside
// @media (hover: hover); keyboard focus (:focus-visible) keeps its look everywhere.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** Every rule's selector with the at-rules it sits in. */
function rules(css: string): { selector: string; within: string[] }[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: { selector: string; within: string[] }[] = [];
  const stack: string[] = [];
  let buf = '';
  for (const c of src) {
    if (c === '{') { stack.push(buf.trim()); buf = ''; }
    else if (c === '}') {
      const sel = stack.pop() ?? '';
      if (sel && !sel.startsWith('@')) out.push({ selector: sel.replace(/\s+/g, ' '), within: stack.filter(s => s.startsWith('@')) });
      buf = '';
    } else if (c === ';') buf = '';
    else buf += c;
  }
  return out;
}

const FILES = ['../game.css', '../cardPlays.css'];
/** The controls whose stuck hover look would mislead: choices, the plays list, the bank chips, hand cards. */
const CONTROLS = ['.tg-plays .row', '.tg-pop .item', '.tg-choices .item', '.tg-bchip', '.tg-handcard', '.tg-hand.fan > .tg-li'];

describe('hover looks need a pointer that hovers', () => {
  const all = FILES.flatMap(f => rules(readFileSync(new URL(f, import.meta.url), 'utf8')));

  it('no :hover rule of those controls stands outside @media (hover: hover)', () => {
    const bad = all.filter(r => r.selector.includes(':hover') && CONTROLS.some(c => r.selector.includes(c))
      && !r.within.some(w => /@media[^{]*\(hover:\s*hover\)/.test(w)));
    expect(bad.map(r => r.selector)).toEqual([]);
  });

  it('each of them still has its hover look for a mouse, and keyboard focus keeps its own', () => {
    for (const c of CONTROLS) {
      expect(all.some(r => r.selector.includes(c) && r.selector.includes(':hover') && r.within.some(w => w.includes('hover: hover'))), c).toBe(true);
    }
    expect(all.some(r => r.selector.includes('.tg-plays .row:focus-visible'))).toBe(true);
    // A card tapped on a touch screen keeps the focus: it is raised for a keyboard's focus only, not :focus-within.
    expect(all.some(r => r.selector.includes('.tg-hand.fan > .tg-li:focus-within'))).toBe(false);
  });
});
