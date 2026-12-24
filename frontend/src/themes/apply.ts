/** Turns a theme into CSS variables and a matching Monaco theme. */
import * as monaco from 'monaco-editor';
import { defineMonacoTheme } from '../editor/highlighter';
import { Emitter } from '../lib/emitter';
import { findTheme } from './registry';
import { COLOR_KEYS, type Theme } from './types';

export const themeApplied = new Emitter<Theme>();

let current: Theme | null = null;
export const currentTheme = () => current ?? findTheme('glass-pink');

const kebab = (key: string) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

export function applyTheme(id: string): void {
  const theme = findTheme(id);
  if (theme === current) return;
  current = theme;
  const root = document.documentElement;
  for (const key of COLOR_KEYS) root.style.setProperty(`--color-${kebab(key)}`, theme.colors[key]);
  root.style.setProperty('--radius', `${theme.effects.radius}px`);
  root.style.setProperty('--blur', `${theme.effects.blur}px`);
  root.style.setProperty('--backdrop', theme.effects.backdrop);
  root.style.setProperty('--color-terminal-bg', theme.terminal.background);
  root.style.colorScheme = theme.appearance;
  root.dataset.theme = theme.id;
  root.dataset.appearance = theme.appearance;
  defineMonacoTheme(theme);
  monaco.editor.setTheme(theme.id);
  themeApplied.emit(theme);
}
