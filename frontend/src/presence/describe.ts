/** Turns what a window shows into what may leave it for Discord. */
import type { Editing } from '../ipc';
import { basename, rootOf } from '../lib/paths';
import { LIQUID_GLASS } from '../themes/liquidGlass';

/** The themes kittycode.dev has language pictures for. */
const PICTURED = [
  'candy',
  'glass-pink',
  'sakura',
  'lavender',
  'midnight',
  'mono-glass',
  'amoled-black',
  'purple',
  'white',
  'black',
];

/** Every other built in theme borrows the pictures whose accent is nearest to its own. */
const NEAREST: Record<string, string> = {
  ocean: 'black',
  neon: 'black',
  sunset: 'glass-pink',
  mocha: 'mono-glass',
  matcha: 'mono-glass',
  peach: 'sakura',
  mint: 'white',
  arctic: 'white',
};

const NEAREST_GLASS: Record<string, string> = {
  clear: 'mono-glass',
  blue: 'black',
  teal: 'black',
  purple: 'purple',
  pink: 'glass-pink',
  red: 'amoled-black',
  orange: 'glass-pink',
  yellow: 'mono-glass',
  green: 'mono-glass',
};

/** Which theme’s pictures on kittycode.dev stand for this one. */
export function picturesFor(theme: string, glassColor: string): string {
  if (PICTURED.includes(theme)) return theme;
  return (theme === LIQUID_GLASS ? NEAREST_GLASS[glassColor] : NEAREST[theme]) ?? 'glass-pink';
}

export interface Shown {
  roots: string[];
  showFolder: boolean;
  showFileName: boolean;
  theme: string;
  /** The tint of Liquid Glass, when that is the theme. */
  glassColor?: string;
  /** How many errors there are, or `null` to leave the number out. */
  errors: number | null;
  file: {
    path: string | null;
    language: string;
    languageName: string;
    line: number;
    lines: number;
  } | null;
}

export function describe(shown: Shown): Editing {
  const { roots, showFolder, showFileName, theme, glassColor, errors, file } = shown;
  // With several folders open, the one the file belongs to.
  const root = (file?.path ? rootOf(file.path, roots) : undefined) ?? roots[0];
  return {
    folder: showFolder && root ? basename(root) : null,
    theme: picturesFor(theme, glassColor ?? 'blue'),
    errors,
    file: file && {
      // An untitled file has no path, so no name either.
      name: showFileName && file.path ? basename(file.path) : null,
      language: file.language,
      languageName: file.languageName,
      line: file.line,
      lines: file.lines,
    },
  };
}
