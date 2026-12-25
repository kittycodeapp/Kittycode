/** The ten themes of the application, used as they are to color the page. */
export interface Theme {
  id: string;
  name: string;
  appearance: 'light' | 'dark';
  colors: Record<string, string>;
  syntax: Record<string, string>;
}

const files = import.meta.glob<Theme>('../../themes/*/theme.json', {
  eager: true,
  import: 'default',
});
const ORDER = [
  'candy',
  'glass-pink',
  'sakura',
  'lavender',
  'midnight',
  'purple',
  'mono-glass',
  'amoled-black',
  'black',
  'white',
];

export const THEMES: Theme[] = ORDER.map((id) => files[`../../themes/${id}/theme.json`]!);

/** Taken from the demo by `scripts/posters.mjs`. */
export const posterOf = (theme: Theme): string => `./posters/${theme.id}.jpg`;

export function themeById(id: string | null): Theme | undefined {
  return THEMES.find((theme) => theme.id === id);
}

/** A color without its transparency, for surfaces that must not show what is behind. */
const solid = (color: string) => color.slice(0, 7);

export function paint(theme: Theme, root: HTMLElement): void {
  const c = theme.colors;
  const variables: Record<string, string> = {
    '--bg': solid(c.bg!),
    '--surface': solid(c.popup!),
    '--sidebar': solid(c.sidebar!),
    '--text': c.text!,
    '--muted': c.textMuted!,
    '--accent': c.accent!,
    '--on-accent': c.accentText!,
    '--soft': c.accentSoft!,
    '--border': c.border!,
    '--code-keyword': theme.syntax.keyword!,
    '--code-string': theme.syntax.string!,
    '--code-function': theme.syntax.function!,
  };
  for (const [name, value] of Object.entries(variables)) root.style.setProperty(name, value);
  root.style.colorScheme = theme.appearance;
}
