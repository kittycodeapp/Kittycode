export interface FuzzyResult {
  score: number;
  indices: number[];
}

/**
 * Subsequence matching that favours word starts and consecutive characters.
 * Returns `null` when `query` is not a subsequence of `text`.
 */
export function fuzzyMatch(text: string, query: string): FuzzyResult | null {
  const needle = query.toLowerCase().replace(/\s+/g, '');
  if (!needle) return { score: 0, indices: [] };
  const haystack = text.toLowerCase();
  const indices: number[] = [];
  let score = 0;
  let from = 0;
  for (const char of needle) {
    // Prefer the next word start over an earlier match in the middle of a word.
    let found = -1;
    for (let i = haystack.indexOf(char, from); i !== -1; i = haystack.indexOf(char, i + 1)) {
      if (found === -1) found = i;
      const previous = indices.at(-1);
      if (previous !== undefined && i === previous + 1) {
        found = i;
        break;
      }
      if (i === 0 || /[\s\-_./:]/.test(text[i - 1] ?? '')) {
        found = i;
        break;
      }
    }
    if (found === -1) return null;
    const previous = indices.at(-1);
    if (previous !== undefined && found === previous + 1) score += 8;
    if (found === 0 || /[\s\-_./:]/.test(text[found - 1] ?? '')) score += 6;
    score += 1;
    indices.push(found);
    from = found + 1;
  }
  return { score: score - text.length / 100, indices };
}

export function fuzzyFilter<T>(
  items: T[],
  query: string,
  text: (item: T) => string,
): { item: T; indices: number[] }[] {
  if (!query.trim()) return items.map((item) => ({ item, indices: [] }));
  return items
    .flatMap((item) => {
      const result = fuzzyMatch(text(item), query);
      return result ? [{ item, ...result }] : [];
    })
    .sort((a, b) => b.score - a.score);
}
