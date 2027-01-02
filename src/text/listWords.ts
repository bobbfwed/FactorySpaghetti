// A list in words, for every sentence the game shows or says: with the Oxford comma (the owner,
// 2027-01-01: "red, white, and blue").

/** "a", "a and b", "a, b, and c" (or "a, b, or c"). */
export function listWords(items: readonly string[], conj: 'and' | 'or' = 'and'): string {
  if (items.length <= 2) return items.join(` ${conj} `);
  return `${items.slice(0, -1).join(', ')}, ${conj} ${items[items.length - 1]!}`;
}
