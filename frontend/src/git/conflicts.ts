/** Finds the conflict markers that Git writes into files. */

export interface Conflict {
  /** 1-based lines of the `<<<<<<<`, `=======` and `>>>>>>>` markers. */
  start: number;
  middle: number;
  end: number;
  /** The `|||||||` marker of the diff3 style, when present. */
  base?: number;
}

export function findConflicts(lines: string[]): Conflict[] {
  const conflicts: Conflict[] = [];
  let open: Partial<Conflict> | null = null;
  lines.forEach((text, index) => {
    const line = index + 1;
    if (/^<{7}( |$)/.test(text)) open = { start: line };
    else if (open && /^\|{7}( |$)/.test(text)) open.base = line;
    else if (open && /^={7}$/.test(text)) open.middle = line;
    else if (open && /^>{7}( |$)/.test(text)) {
      if (open.middle) conflicts.push({ ...(open as Conflict), end: line });
      open = null;
    }
  });
  return conflicts;
}

export type Side = 'current' | 'incoming' | 'both';

/** The lines that replace a conflict block when one side is accepted. */
export function resolveConflictLines(lines: string[], conflict: Conflict, side: Side): string[] {
  const current = lines.slice(conflict.start, (conflict.base ?? conflict.middle) - 1);
  const incoming = lines.slice(conflict.middle, conflict.end - 1);
  if (side === 'current') return current;
  return side === 'incoming' ? incoming : [...current, ...incoming];
}
