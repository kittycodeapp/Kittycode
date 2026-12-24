/** A line diff (Myers) that reports the hunks shown in the editor gutter. */

export interface Hunk {
  type: 'added' | 'modified' | 'deleted';
  /** 1-based lines of the new text. For deletions both name the line before the gap. */
  start: number;
  end: number;
}

/** Above this many differences the whole middle is reported as modified. */
const MAX_EDITS = 3000;

/** Returns, for each new line, whether it is kept, and which old lines survive. */
function matches(a: string[], b: string[]): [number, number][] | null {
  const n = a.length;
  const m = b.length;
  const max = Math.min(n + m, MAX_EDITS);
  const offset = max + 1;
  const v = new Int32Array(2 * offset + 1);
  const trace: Int32Array[] = [];
  for (let d = 0; d <= max; d++) {
    trace.push(v.slice(offset - d - 1, offset + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && v[offset + k - 1]! < v[offset + k + 1]!)
          ? v[offset + k + 1]!
          : v[offset + k - 1]! + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) return backtrack(trace, d, n, m);
    }
  }
  return null;
}

function backtrack(trace: Int32Array[], depth: number, n: number, m: number): [number, number][] {
  const pairs: [number, number][] = [];
  let x = n;
  let y = m;
  for (let d = depth; d > 0; d--) {
    // Snapshot of the furthest points before step `d`, for diagonals -d-1 ..= d+1.
    const v = trace[d]!;
    const at = (k: number) => v[k + d + 1]!;
    const k = x - y;
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
    const previousK = down ? k + 1 : k - 1;
    const previousX = at(previousK);
    const previousY = previousX - previousK;
    const startX = down ? previousX : previousX + 1;
    const startY = startX - k;
    while (x > startX && y > startY) pairs.push([--x, --y]);
    x = previousX;
    y = previousY;
  }
  while (x > 0 && y > 0) pairs.push([--x, --y]);
  return pairs.reverse();
}

const split = (text: string) => (text === '' ? [] : text.split(/\r?\n/));

export function diffLines(oldText: string, newText: string): Hunk[] {
  const a = split(oldText);
  const b = split(newText);
  // Trimming what is equal at both ends keeps the search small for typical edits.
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;
  const oldMiddle = a.slice(head, a.length - tail);
  const newMiddle = b.slice(head, b.length - tail);
  const pairs = matches(oldMiddle, newMiddle) ?? [];

  const hunks: Hunk[] = [];
  let x = 0;
  let y = 0;
  for (const [mx, my] of [...pairs, [oldMiddle.length, newMiddle.length] as [number, number]]) {
    const removed = mx - x;
    const added = my - y;
    if (added > 0)
      hunks.push({
        type: removed > 0 ? 'modified' : 'added',
        start: head + y + 1,
        end: head + my,
      });
    else if (removed > 0)
      hunks.push({ type: 'deleted', start: Math.max(1, head + y), end: Math.max(1, head + y) });
    x = mx + 1;
    y = my + 1;
  }
  return hunks;
}
