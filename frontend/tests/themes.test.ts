import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Theme } from '../src/themes/types';
import { themeProblems } from '../src/themes/validate';

const directory = new URL('../../themes/', import.meta.url);
const themes = readdirSync(directory).map(
  (name) => JSON.parse(readFileSync(new URL(`${name}/theme.json`, directory), 'utf8')) as Theme,
);

type Color = [number, number, number, number];
const parse = (hex: string): Color => {
  const n = (at: number) => parseInt(hex.slice(at, at + 2), 16);
  return [n(1), n(3), n(5), hex.length > 7 ? n(7) / 255 : 1];
};
/** `top` painted over the opaque color `bottom`. */
const over = (top: Color, bottom: Color): Color => [
  top[0] * top[3] + bottom[0] * (1 - top[3]),
  top[1] * top[3] + bottom[1] * (1 - top[3]),
  top[2] * top[3] + bottom[2] * (1 - top[3]),
  1,
];
const luminance = ([r, g, b]: Color) => {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};
const contrast = (a: Color, b: Color) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

describe('built in themes', () => {
  it('are the ten requested ones', () => {
    expect(themes.map((t) => t.id).sort()).toEqual(
      [
        'amoled-black',
        'black',
        'candy',
        'glass-pink',
        'lavender',
        'midnight',
        'mono-glass',
        'purple',
        'sakura',
        'white',
      ].sort(),
    );
  });

  describe.each(themes)('$name', (theme) => {
    const c = theme.colors;
    const surface = (key: keyof Theme['colors']) => over(parse(c[key]), parse(c.bg));
    const ratio = (foreground: string, background: Color) =>
      contrast(over(parse(foreground), background), background);

    it('defines every token', () => {
      expect(themeProblems(theme)).toEqual([]);
    });

    it('keeps text readable on its surfaces (WCAG AA)', () => {
      for (const key of ['bg', 'sidebar', 'editor', 'panel', 'popup', 'tabBar'] as const)
        expect(ratio(c.text, surface(key)), `text on ${key}`).toBeGreaterThanOrEqual(4.5);
      for (const key of ['sidebar', 'editor', 'popup'] as const)
        expect(ratio(c.textMuted, surface(key)), `muted on ${key}`).toBeGreaterThanOrEqual(4.5);
      expect(ratio(c.statusBarText, surface('statusBar')), 'status bar').toBeGreaterThanOrEqual(
        4.5,
      );
      expect(
        ratio(c.accentText, over(parse(c.accent), surface('popup'))),
        'button',
      ).toBeGreaterThanOrEqual(4.5);
    });

    it('keeps code readable', () => {
      for (const [name, color] of Object.entries(theme.syntax)) {
        const minimum = name === 'comment' || name === 'punctuation' ? 3 : 4.5;
        expect(ratio(color, surface('editor')), name).toBeGreaterThanOrEqual(minimum);
      }
    });

    it('keeps terminal colors visible', () => {
      const background = parse(theme.terminal.background);
      expect(ratio(theme.terminal.foreground, background)).toBeGreaterThanOrEqual(4.5);
      const readable = Object.entries(theme.terminal).filter(
        ([name]) => !/background|selection|black|white|Black|White/.test(name),
      );
      for (const [name, color] of readable)
        expect(ratio(color, background), name).toBeGreaterThanOrEqual(3);
    });
  });
});
