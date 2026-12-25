/** Turns a theme into CSS variables and a matching Monaco theme. */
import * as monaco from 'monaco-editor';
import { defineMonacoTheme } from '../editor/highlighter';
import { Emitter } from '../lib/emitter';
import { setting } from '../settings/store';
import { LIQUID_GLASS, liquidGlass, type LiquidOptions } from './liquidGlass';
import { findTheme } from './registry';
import { COLOR_KEYS, type Theme } from './types';

export const themeApplied = new Emitter<Theme>();

let current: Theme | null = null;
export const currentTheme = () => current ?? findTheme('glass-pink');

/** Corners stay crisp, whatever a theme asks for. */
const MAX_RADIUS = 10;

const kebab = (key: string) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** The color and strength the person chose for Liquid Glass. */
export const liquidOptions = (): LiquidOptions => ({
  color: setting.string('workbench.liquidGlass.color'),
  strength: setting.number('workbench.liquidGlass.strength'),
});

/** The CSS variables of the window. */
function paint(theme: Theme): void {
  const root = document.documentElement;
  for (const key of COLOR_KEYS) root.style.setProperty(`--color-${kebab(key)}`, theme.colors[key]);
  root.style.setProperty('--radius', `${Math.min(theme.effects.radius, MAX_RADIUS)}px`);
  root.style.setProperty('--blur', `${theme.effects.blur}px`);
  root.style.setProperty('--backdrop', theme.effects.backdrop);
  root.style.setProperty('--color-terminal-bg', theme.terminal.background);
  root.style.colorScheme = theme.appearance;
  root.dataset.appearance = theme.appearance;
  if (theme.glass) {
    root.dataset.material = 'glass';
    root.style.setProperty('--glass-rim', String(theme.glass.rim));
    root.style.setProperty('--glass-sheen', String(theme.glass.sheen));
    root.style.setProperty('--glass-saturate', `${theme.glass.saturate}%`);
  } else delete root.dataset.material;
}

export function applyTheme(id: string, glass: LiquidOptions = liquidOptions()): void {
  const found = findTheme(id);
  const theme = found.id === LIQUID_GLASS ? liquidGlass(glass) : found;
  if (theme === current) return;
  current = theme;
  paint(theme);
  document.documentElement.dataset.theme = theme.id;
  defineMonacoTheme(theme);
  monaco.editor.setTheme(theme.id);
  themeApplied.emit(theme);
}

/**
 * Only the window's colors, while the strength is being dragged: redrawing the editor and the
 * terminals for every step would stutter. They follow once the choice is saved.
 */
export function previewGlass(options: LiquidOptions): void {
  paint(liquidGlass(options));
}
