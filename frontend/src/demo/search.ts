/** Search over the virtual files, with the result shapes of the Rust search. */
import type { SearchMatch, SearchOptions } from '../ipc';

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function searchPattern(query: string, options: SearchOptions): RegExp {
  let source = options.regex ? query : escape(query);
  if (options.wholeWord) source = `\\b(?:${source})\\b`;
  return new RegExp(source, options.caseSensitive ? 'g' : 'gi');
}

export function searchText(content: string, pattern: RegExp): SearchMatch[] {
  const matches: SearchMatch[] = [];
  content.split('\n').forEach((line, index) => {
    for (const found of line.matchAll(pattern)) {
      if (!found[0]) continue;
      const from = Math.max(0, found.index - 40);
      matches.push({
        line: index + 1,
        column: found.index + 1,
        endColumn: found.index + 1 + found[0].length,
        preview: line.slice(from, from + 200),
        previewStart: found.index - from,
        previewEnd: found.index - from + found[0].length,
      });
    }
  });
  return matches;
}

function globPattern(glob: string): RegExp {
  let source = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === '*' && glob[i + 1] === '*') {
      // `a/**/b` also matches `a/b`.
      if (glob[i + 2] === '/') {
        source += '(?:.*/)?';
        i += 2;
      } else {
        source += '.*';
        i += 1;
      }
    } else if (c === '*') source += '[^/]*';
    else if (c === '?') source += '[^/]';
    else if (c === '{') source += '(?:';
    else if (c === '}') source += ')';
    else if (c === ',') source += '|';
    else source += escape(c);
  }
  // A glob without a slash names a file or folder at any depth.
  return new RegExp(glob.includes('/') ? `^${source}(?:/.*)?$` : `(?:^|/)${source}(?:/.*)?$`);
}

export function included(relative: string, include: string[], exclude: string[]): boolean {
  const any = (globs: string[]) => globs.some((glob) => globPattern(glob).test(relative));
  return (!include.length || any(include)) && !any(exclude);
}

/** Matches the characters of `query` in order; higher scores for runs and name starts. */
export function fuzzy(query: string, text: string): { score: number; indices: number[] } | null {
  const lower = text.toLowerCase();
  const indices: number[] = [];
  let score = 0;
  let from = 0;
  for (const c of query.toLowerCase().replaceAll(' ', '')) {
    const at = lower.indexOf(c, from);
    if (at < 0) return null;
    const starts = at === 0 || '/_-.'.includes(lower[at - 1]!);
    score += 1 + (at === indices.at(-1)! + 1 ? 5 : 0) + (starts ? 3 : 0);
    indices.push(at);
    from = at + 1;
  }
  return { score: score - text.length / 100, indices };
}
