/** Built in themes plus those contributed by extensions. */
import { create } from 'zustand';
import { DEFAULT_GLASS, liquidGlass } from './liquidGlass';
import type { Theme } from './types';
import { themeProblems } from './validate';

const files = import.meta.glob<Theme>('../../../themes/*/theme.json', {
  eager: true,
  import: 'default',
});

/** The order in which the theme picker lists the built in themes. */
const ORDER = [
  'liquid-glass',
  'candy',
  'glass-pink',
  'sakura',
  'lavender',
  'midnight',
  'mono-glass',
  'amoled-black',
  'purple',
  'ocean',
  'neon',
  'sunset',
  'mocha',
  'matcha',
  'white',
  'peach',
  'mint',
  'arctic',
  'black',
];

export const BUILTIN_THEMES: Theme[] = [...Object.values(files), liquidGlass(DEFAULT_GLASS)].sort(
  (a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id),
);

export const useThemes = create<{ themes: Theme[] }>(() => ({ themes: BUILTIN_THEMES }));

/** The theme with this id, or the default one if it is not there (any more). */
export function findTheme(id: string, themes = useThemes.getState().themes): Theme {
  return themes.find((theme) => theme.id === id) ?? themes.find((t) => t.id === 'glass-pink')!;
}

export function setExtensionThemes(candidates: unknown[]): string[] {
  const problems: string[] = [];
  const themes = [...BUILTIN_THEMES];
  for (const candidate of candidates) {
    const found = themeProblems(candidate);
    const theme = candidate as Theme;
    if (found.length) problems.push(`theme ${theme?.id ?? '?'}: ${found.join(', ')}`);
    else if (themes.some((t) => t.id === theme.id))
      problems.push(`theme ${theme.id}: the id is already in use`);
    else themes.push(theme);
  }
  useThemes.setState({ themes });
  return problems;
}
