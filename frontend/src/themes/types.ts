export interface Theme {
  id: string;
  name: string;
  description: string;
  appearance: 'light' | 'dark';
  colors: Record<ColorKey, string>;
  syntax: Record<SyntaxKey, string>;
  terminal: Record<TerminalKey, string>;
  effects: { radius: number; blur: number; backdrop: string };
  /** Surfaces drawn as glass: a bright rim, a sheen and stronger blur behind popups. */
  glass?: { rim: number; sheen: number; saturate: number };
}

export const COLOR_KEYS = [
  'bg',
  'chrome',
  'sidebar',
  'editor',
  'tabBar',
  'tabActive',
  'panel',
  'statusBar',
  'statusBarText',
  'popup',
  'input',
  'text',
  'textMuted',
  'accent',
  'accentText',
  'accentSoft',
  'hover',
  'border',
  'selection',
  'lineHighlight',
  'lineNumber',
  'success',
  'warning',
  'error',
  'info',
  'added',
  'modified',
  'deleted',
  'conflict',
  'debugLine',
  'findMatch',
] as const;
export type ColorKey = (typeof COLOR_KEYS)[number];

export const SYNTAX_KEYS = [
  'comment',
  'string',
  'keyword',
  'number',
  'constant',
  'function',
  'type',
  'variable',
  'parameter',
  'property',
  'operator',
  'punctuation',
  'tag',
  'attribute',
  'regexp',
  'heading',
  'link',
] as const;
export type SyntaxKey = (typeof SYNTAX_KEYS)[number];

export const TERMINAL_KEYS = [
  'background',
  'foreground',
  'cursor',
  'selection',
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite',
] as const;
export type TerminalKey = (typeof TERMINAL_KEYS)[number];
