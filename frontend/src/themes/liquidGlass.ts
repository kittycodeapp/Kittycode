/**
 * Liquid Glass: one theme in several colors and strengths. It is computed, not a theme.json,
 * because every color follows from the chosen tint and how clear the glass is.
 */
import type { Theme } from './types';

export const LIQUID_GLASS = 'liquid-glass';

export interface LiquidColor {
  id: string;
  name: string;
  hue: number;
  saturation: number;
  /** Keywords take the tint, except where the tint is too grey to stand out. */
  keywordHue?: number;
}

export const LIQUID_COLORS: LiquidColor[] = [
  { id: 'clear', name: 'Clear', hue: 215, saturation: 12, keywordHue: 320 },
  { id: 'blue', name: 'Blue', hue: 213, saturation: 100 },
  { id: 'purple', name: 'Purple', hue: 268, saturation: 90 },
  { id: 'pink', name: 'Pink', hue: 328, saturation: 95 },
  { id: 'red', name: 'Red', hue: 354, saturation: 90 },
  { id: 'orange', name: 'Orange', hue: 24, saturation: 100 },
  { id: 'yellow', name: 'Yellow', hue: 46, saturation: 100 },
  { id: 'green', name: 'Green', hue: 140, saturation: 72 },
  { id: 'teal', name: 'Teal', hue: 180, saturation: 82 },
];

export interface LiquidOptions {
  color: string;
  /** 0 is nearly solid, 100 as clear as the glass gets. */
  strength: number;
}

export const DEFAULT_GLASS: LiquidOptions = { color: 'blue', strength: 60 };

type Rgb = [number, number, number];

function fromHsl(hue: number, saturation: number, lightness: number): Rgb {
  const s = saturation / 100;
  const channel = (n: number) => {
    const k = (n + hue / 30 + 12) % 12;
    return (
      lightness - s * Math.min(lightness, 1 - lightness) * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    );
  };
  return [channel(0), channel(8), channel(4)];
}

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminance = ([r, g, b]: Rgb) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

const byte = (v: number) =>
  Math.round(Math.max(0, Math.min(1, v)) * 255)
    .toString(16)
    .padStart(2, '0');

/**
 * The color of this hue with exactly this brightness to the eye. Yellow and blue of the same
 * HSL lightness are far apart, and text has to stay readable on every tint.
 */
function tone(hue: number, saturation: number, brightness: number): string {
  let low = 0;
  let high = 1;
  for (let i = 0; i < 20; i++) {
    const middle = (low + high) / 2;
    if (luminance(fromHsl(hue, saturation, middle)) < brightness) low = middle;
    else high = middle;
  }
  return `#${fromHsl(hue, saturation, low).map(byte).join('')}`;
}

const alpha = (color: string, opacity: number) => `${color}${byte(opacity)}`;

const cache = new Map<string, Theme>();

/** The same options give the same object, so that applying twice does nothing. */
export function liquidGlass(options: LiquidOptions): Theme {
  const color =
    LIQUID_COLORS.find((c) => c.id === options.color) ??
    LIQUID_COLORS.find((c) => c.id === DEFAULT_GLASS.color)!;
  const strength = Number.isFinite(options.strength)
    ? Math.round(Math.max(0, Math.min(100, options.strength)))
    : DEFAULT_GLASS.strength;
  const key = `${color.id}:${strength}`;
  let theme = cache.get(key);
  if (!theme) cache.set(key, (theme = build(color, strength / 100)));
  return theme;
}

function build({ hue, saturation: s, keywordHue }: LiquidColor, k: number): Theme {
  const bg = tone(hue, s * 0.5, 0.006);
  const surface = tone(hue, s * 0.32, 0.016);
  const popup = tone(hue, s * 0.36, 0.02);
  const text = tone(hue, 40, 0.9);
  const muted = tone(hue, 30, 0.72);
  const accent = tone(hue, s, 0.46);
  const accentText = tone(hue, Math.min(s, 60), 0.008);
  const keyword = tone(keywordHue ?? hue, keywordHue ? 100 : s, 0.66);
  const white = '#ffffff';
  // The light behind the glass: the tint and its two neighbors.
  const light = 0.4 + 0.55 * k;
  const orb = (at: string, shift: number, core: number, fade: number, strength = light) =>
    `radial-gradient(circle at ${at}, ${alpha(tone(hue + shift, s, 0.13), strength)} 0, ` +
    `${alpha(tone(hue + shift, s, 0.13), strength)} ${core}px, transparent ${fade}px)`;
  const solid = (from: number) => from - (from - 0.36) * k;

  return {
    id: LIQUID_GLASS,
    name: 'Liquid Glass',
    description: 'Clear glass over colored light, in your color',
    appearance: 'dark',
    colors: {
      bg,
      chrome: alpha(surface, solid(0.88)),
      sidebar: alpha(surface, solid(0.86)),
      editor: alpha(surface, 0.94 - 0.36 * k),
      tabBar: alpha(surface, solid(0.86)),
      tabActive: alpha(white, 0.1 + 0.06 * k),
      panel: alpha(surface, solid(0.88)),
      statusBar: alpha(accent, 0.9 - 0.12 * k),
      statusBarText: accentText,
      popup: alpha(popup, 0.96 - 0.24 * k),
      input: alpha(white, 0.07),
      text,
      textMuted: muted,
      accent,
      accentText,
      accentSoft: alpha(accent, 0.24),
      hover: alpha(white, 0.08),
      border: alpha(white, 0.1 + 0.1 * k),
      selection: alpha(accent, 0.28),
      lineHighlight: alpha(white, 0.045),
      lineNumber: tone(hue, 24, 0.3),
      success: '#7ef0b4',
      warning: '#ffd479',
      error: '#ffa0b0',
      info: '#9fd0ff',
      added: '#7ef0b4',
      modified: '#ffd479',
      deleted: '#ffa0b0',
      conflict: '#f0b0ff',
      debugLine: '#ffd86640',
      findMatch: '#ffc93c59',
    },
    syntax: {
      comment: tone(hue, 18, 0.46),
      string: tone(30, 100, 0.66),
      keyword,
      number: tone(48, 100, 0.68),
      constant: tone(265, 100, 0.62),
      function: tone(198, 100, 0.66),
      type: tone(318, 100, 0.64),
      variable: text,
      parameter: tone(285, 70, 0.68),
      property: tone(212, 60, 0.72),
      operator: tone(hue, Math.max(s, 30), 0.68),
      punctuation: tone(hue, 18, 0.55),
      tag: keyword,
      attribute: tone(265, 100, 0.62),
      regexp: tone(140, 75, 0.68),
      heading: keyword,
      link: tone(198, 100, 0.66),
    },
    terminal: {
      // Clear, so that the panel's glass goes on under the shell.
      background: '#00000000',
      foreground: text,
      cursor: accent,
      selection: alpha(accent, 0.35),
      black: tone(hue, 20, 0.08),
      red: '#ff9aa8',
      green: '#86eeb0',
      yellow: '#ffd479',
      blue: '#9cc4ff',
      magenta: '#ffa0e0',
      cyan: '#8ce8f0',
      white: '#e4e8f0',
      brightBlack: tone(hue, 16, 0.34),
      brightRed: '#ffb4c0',
      brightGreen: '#aef5ca',
      brightYellow: '#ffe3a3',
      brightBlue: '#bcd6ff',
      brightMagenta: '#ffc0ea',
      brightCyan: '#b4f2f6',
      brightWhite: '#ffffff',
    },
    effects: {
      radius: 10,
      blur: Math.round(10 + 26 * k),
      backdrop: [
        orb('14% 20%', 0, 90, 340),
        orb('86% 12%', 42, 60, 280),
        orb('72% 84%', -46, 120, 420),
        orb('6% 94%', 42, 50, 230),
        orb('48% 46%', 0, 30, 300, light * 0.7),
        `linear-gradient(150deg, ${tone(hue, s * 0.55, 0.012)}, ${bg})`,
      ].join(', '),
    },
    glass: {
      rim: 0.12 + 0.3 * k,
      sheen: 0.015 + 0.045 * k,
      saturate: Math.round(120 + 70 * k),
    },
  };
}
