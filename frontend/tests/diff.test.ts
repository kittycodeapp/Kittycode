import { describe, expect, it } from 'vitest';
import { findConflicts, resolveConflictLines } from '../src/git/conflicts';
import { diffLines, type Hunk } from '../src/git/diff';

const lines = (...l: string[]) => l.join('\n');

describe('diffLines', () => {
  it('reports nothing for equal texts, whatever the line endings', () => {
    expect(diffLines('a\nb\n', 'a\r\nb\r\n')).toEqual([]);
  });
  it('finds additions, modifications and deletions', () => {
    expect(diffLines(lines('a', 'b', 'c'), lines('a', 'x', 'b', 'c'))).toEqual([
      { type: 'added', start: 2, end: 2 },
    ]);
    expect(diffLines(lines('a', 'b', 'c'), lines('a', 'B', 'c'))).toEqual([
      { type: 'modified', start: 2, end: 2 },
    ]);
    expect(diffLines(lines('a', 'b', 'c'), lines('a', 'c'))).toEqual([
      { type: 'deleted', start: 1, end: 1 },
    ]);
  });
  it('separates distant changes', () => {
    const before = lines('1', '2', '3', '4', '5', '6');
    const after = lines('one', '2', '3', '4', '5', '6', '7');
    expect(diffLines(before, after)).toEqual([
      { type: 'modified', start: 1, end: 1 },
      { type: 'added', start: 7, end: 7 },
    ]);
  });
  it('handles empty sides', () => {
    expect(diffLines('', 'a\nb')).toEqual([{ type: 'added', start: 1, end: 2 }]);
    expect(diffLines('a', '')).toEqual([{ type: 'deleted', start: 1, end: 1 }]);
  });

  // Applying the hunks must account for every line of the new text exactly once.
  it('is consistent for random edits', () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let round = 0; round < 500; round++) {
      const a = Array.from({ length: random(30) }, () => String(random(6)));
      const b = [...a];
      for (let edit = 0; edit < random(6); edit++) {
        const at = random(b.length + 1);
        const kind = random(3);
        if (kind === 0) b.splice(at, 0, String(random(9)));
        else if (kind === 1) b.splice(at, 1);
        else if (at < b.length) b[at] = 'changed';
      }
      const hunks = diffLines(a.join('\n'), b.join('\n'));
      const changed = new Set<number>();
      for (const hunk of hunks.filter((h: Hunk) => h.type !== 'deleted'))
        for (let line = hunk.start; line <= hunk.end; line++) changed.add(line);
      const kept = b.filter((_, index) => !changed.has(index + 1));
      // The unchanged lines of the new text are a subsequence of the old text.
      let from = 0;
      for (const line of kept) {
        const found = a.indexOf(line, from);
        expect(found, `round ${round}`).toBeGreaterThanOrEqual(0);
        from = found + 1;
      }
    }
  });
});

describe('merge conflicts', () => {
  const text = [
    'start',
    '<<<<<<< HEAD',
    'ours',
    '||||||| base',
    'old',
    '=======',
    'theirs 1',
    'theirs 2',
    '>>>>>>> feature',
    'end',
  ];
  it('finds the markers and resolves each side', () => {
    const [conflict] = findConflicts(text);
    expect(conflict).toEqual({ start: 2, base: 4, middle: 6, end: 9 });
    expect(resolveConflictLines(text, conflict!, 'current')).toEqual(['ours']);
    expect(resolveConflictLines(text, conflict!, 'incoming')).toEqual(['theirs 1', 'theirs 2']);
    expect(resolveConflictLines(text, conflict!, 'both')).toHaveLength(3);
  });
  it('ignores unfinished blocks', () => {
    expect(findConflicts(['<<<<<<< HEAD', 'a', '======='])).toEqual([]);
    expect(findConflicts(['=======', '>>>>>>> x'])).toEqual([]);
  });
});
