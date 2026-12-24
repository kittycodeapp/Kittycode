/**
 * Canonical form of key bindings: chords such as `shift+meta+p`, two-stroke bindings separated
 * by a space. `mod` in a binding means Cmd on macOS and Ctrl elsewhere.
 */
export type Platform = 'mac' | 'other';

export interface KeyLike {
  key: string;
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

const MODIFIERS = ['ctrl', 'alt', 'shift', 'meta'] as const;

const NAMED: Record<string, string> = {
  arrowup: 'up',
  arrowdown: 'down',
  arrowleft: 'left',
  arrowright: 'right',
  ' ': 'space',
  esc: 'escape',
  del: 'delete',
  return: 'enter',
};

const ALIASES: Record<string, string> = {
  cmd: 'meta',
  command: 'meta',
  win: 'meta',
  super: 'meta',
  control: 'ctrl',
  option: 'alt',
  opt: 'alt',
};

/** Physical keys whose character depends on the keyboard layout. */
const PUNCTUATION_CODES: Record<string, string> = {
  Slash: '/',
  Backslash: '\\',
  Comma: ',',
  Period: '.',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Backquote: '`',
  Minus: '-',
  Equal: '=',
};
const PUNCTUATION = new Set(Object.values(PUNCTUATION_CODES));

function join(modifiers: Set<string>, key: string): string {
  return [...MODIFIERS.filter((m) => modifiers.has(m)), key].join('+');
}

export function parseChord(text: string, platform: Platform): string | null {
  // A trailing "+" means the plus key itself.
  const parts = text.trim().toLowerCase().split('+');
  const key = parts.pop();
  if (!key) return null;
  const modifiers = new Set<string>();
  for (const part of parts) {
    let name = ALIASES[part] ?? part;
    if (name === 'mod') name = platform === 'mac' ? 'meta' : 'ctrl';
    if (!MODIFIERS.includes(name as (typeof MODIFIERS)[number])) return null;
    modifiers.add(name);
  }
  const name = ALIASES[key] ?? key;
  if (name === 'mod' || MODIFIERS.includes(name as (typeof MODIFIERS)[number])) return null;
  return join(modifiers, NAMED[key] ?? key);
}

/** Canonicalises a binding of one or two chords, or returns `null` if it is not valid. */
export function parseBinding(text: string, platform: Platform): string | null {
  const chords = text.trim().split(/\s+/);
  if (chords.length > 2 || !chords[0]) return null;
  const parsed = chords.map((chord) => parseChord(chord, platform));
  return parsed.includes(null) ? null : parsed.join(' ');
}

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'CapsLock', 'AltGraph', 'Dead']);

/**
 * The chords a key event can stand for, most specific first. Both the character the layout
 * produces and the physical key are considered, so `mod+/` works where `/` needs Shift.
 */
export function eventToChords(event: KeyLike): string[] {
  if (MODIFIER_KEYS.has(event.key) && !event.code.startsWith('Key')) return [];
  const modifiers = new Set<string>();
  if (event.ctrlKey) modifiers.add('ctrl');
  if (event.altKey) modifiers.add('alt');
  if (event.shiftKey) modifiers.add('shift');
  if (event.metaKey) modifiers.add('meta');

  if (/^[a-z]$/i.test(event.key)) return [join(modifiers, event.key.toLowerCase())];
  if (/^Key[A-Z]$/.test(event.code)) return [join(modifiers, event.code.slice(3).toLowerCase())];

  const chords: string[] = [];
  const digit = /^(?:Digit|Numpad)([0-9])$/.exec(event.code)?.[1];
  if (digit) chords.push(join(modifiers, digit));
  if (PUNCTUATION.has(event.key)) {
    const withoutShift = new Set(modifiers);
    withoutShift.delete('shift');
    const physical = PUNCTUATION_CODES[event.code];
    if (physical) chords.push(join(modifiers, physical));
    chords.push(join(withoutShift, event.key));
  } else if (PUNCTUATION_CODES[event.code]) {
    chords.push(join(modifiers, PUNCTUATION_CODES[event.code]!));
  }
  if (!chords.length) {
    const name = event.key.toLowerCase();
    chords.push(join(modifiers, NAMED[name] ?? name));
  }
  return [...new Set(chords)];
}

const MAC_SYMBOLS: Record<string, string> = {
  ctrl: '⌃',
  alt: '⌥',
  shift: '⇧',
  meta: '⌘',
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
  enter: '↩',
  backspace: '⌫',
  delete: '⌦',
  escape: '⎋',
  tab: '⇥',
};

export function formatBinding(binding: string, platform: Platform): string {
  return binding
    .split(' ')
    .map((chord) => {
      const parts = chord === '+' ? ['+'] : chord.split('+');
      if (platform === 'mac')
        return parts.map((p) => MAC_SYMBOLS[p] ?? capitalise(p)).join('');
      return parts.map((p) => (p === 'meta' ? 'Win' : capitalise(p))).join('+');
    })
    .join(' ');
}

function capitalise(text: string): string {
  return text.length === 1 ? text.toUpperCase() : text[0]!.toUpperCase() + text.slice(1);
}
