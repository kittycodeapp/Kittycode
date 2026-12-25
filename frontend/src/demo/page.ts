/** What the website around the demo may tell it, in a message or in the address. */
export interface FromPage {
  theme?: unknown;
  glass?: { color?: unknown; strength?: unknown };
  /** The visitor is still choosing: the demo only shows itself. */
  asking?: unknown;
  /** The visitor is done choosing: the editor gets the keyboard. */
  focus?: unknown;
}

/** The settings behind a choice made on the website. Anything it did not say stays as it is. */
export function themeSettings({ theme, glass }: FromPage): Record<string, string | number> {
  const settings: Record<string, string | number> = {};
  if (typeof theme === 'string') settings['workbench.colorTheme'] = theme;
  if (typeof glass?.color === 'string') settings['workbench.liquidGlass.color'] = glass.color;
  if (typeof glass?.strength === 'number' && Number.isFinite(glass.strength))
    settings['workbench.liquidGlass.strength'] = glass.strength;
  return settings;
}

/** `?theme=liquid-glass&glass=pink&strength=80` */
export function fromAddress(search: string): FromPage {
  const asked = new URLSearchParams(search);
  const strength = asked.get('strength');
  return {
    theme: asked.get('theme'),
    glass: { color: asked.get('glass'), strength: strength === null ? null : Number(strength) },
    asking: asked.has('asking'),
  };
}
