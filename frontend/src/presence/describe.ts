/** Turns what a window shows into what may leave it for Discord. */
import type { Editing } from '../ipc';
import { basename, rootOf } from '../lib/paths';
import { BUILTIN_THEMES } from '../themes/registry';

export interface Shown {
  roots: string[];
  showFolder: boolean;
  theme: string;
  file: {
    path: string | null;
    language: string;
    languageName: string;
    line: number;
    lines: number;
  } | null;
}

export function describe({ roots, showFolder, theme, file }: Shown): Editing {
  // With several folders open, the one the file belongs to.
  const root = (file?.path ? rootOf(file.path, roots) : undefined) ?? roots[0];
  return {
    folder: showFolder && root ? basename(root) : null,
    // Logos exist for the built in themes only.
    theme: BUILTIN_THEMES.some((t) => t.id === theme) ? theme : 'glass-pink',
    file: file && {
      language: file.language,
      languageName: file.languageName,
      line: file.line,
      lines: file.lines,
    },
  };
}
