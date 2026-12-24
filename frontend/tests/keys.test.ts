import { describe, expect, it } from 'vitest';
import { DEFAULT_BINDINGS, NON_MAC_TERMINAL_BINDINGS } from '../src/commands/defaults';
import {
  buildKeymap,
  findConflicts,
  resolveKey,
  type KeyContext,
} from '../src/commands/keybindings';
import { eventToChords, formatBinding, parseBinding, type KeyLike } from '../src/commands/keys';

const key = (init: Partial<KeyLike>): KeyLike => ({
  key: '',
  code: '',
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...init,
});
const editor: KeyContext = { editor: true, terminal: false, explorer: false, debugging: false };

describe('parsing', () => {
  it('maps mod to the platform key and orders modifiers', () => {
    expect(parseBinding('Shift+Mod+P', 'mac')).toBe('shift+meta+p');
    expect(parseBinding('cmd+shift+p', 'mac')).toBe('shift+meta+p');
    expect(parseBinding('mod+k mod+s', 'other')).toBe('ctrl+k ctrl+s');
  });
  it('rejects what is not a binding', () => {
    for (const bad of ['', 'mod', 'mod+', 'a b c', 'hyper+a'])
      expect(parseBinding(bad, 'mac'), bad).toBeNull();
  });
  it('formats for the platform', () => {
    expect(formatBinding('shift+meta+p', 'mac')).toBe('⇧⌘P');
    expect(formatBinding('ctrl+k ctrl+s', 'other')).toBe('Ctrl+K Ctrl+S');
  });
});

describe('key events', () => {
  it('uses the produced character and the physical key', () => {
    // Swiss German layout: "/" is Shift+7.
    const chords = eventToChords(
      key({ key: '/', code: 'Digit7', ctrlKey: true, shiftKey: true }),
    );
    expect(chords).toContain('ctrl+/');
    expect(chords).toContain('ctrl+shift+7');
  });
  it('keeps letters layout independent of modifiers', () => {
    expect(eventToChords(key({ key: 'ß', code: 'KeyS', altKey: true }))).toEqual(['alt+s']);
    expect(eventToChords(key({ key: 'Z', code: 'KeyY', shiftKey: true }))).toEqual(['shift+z']);
  });
  it('ignores bare modifiers', () => {
    expect(eventToChords(key({ key: 'Shift', code: 'ShiftLeft', shiftKey: true }))).toEqual([]);
  });
});

describe('resolution', () => {
  const keymap = buildKeymap(DEFAULT_BINDINGS, [], 'mac');
  it('prefers the context specific command', () => {
    expect(resolveKey(keymap, ['meta+f'], editor, null)).toEqual({
      type: 'run',
      command: 'actions.find',
    });
    expect(
      resolveKey(keymap, ['meta+f'], { ...editor, editor: false, terminal: true }, null),
    ).toEqual({ type: 'run', command: 'workbench.action.terminal.find' });
  });
  it('switches F5 while debugging', () => {
    expect(resolveKey(keymap, ['f5'], editor, null)).toMatchObject({
      command: 'workbench.action.debug.start',
    });
    expect(resolveKey(keymap, ['f5'], { ...editor, debugging: true }, null)).toMatchObject({
      command: 'workbench.action.debug.continue',
    });
  });
  it('handles two stroke bindings', () => {
    const first = resolveKey(keymap, ['meta+k'], editor, null);
    expect(first).toEqual({ type: 'pending', prefix: 'meta+k' });
    expect(resolveKey(keymap, ['meta+s'], editor, 'meta+k')).toEqual({
      type: 'run',
      command: 'workbench.action.openGlobalKeybindings',
    });
    expect(resolveKey(keymap, ['q'], editor, 'meta+k')).toEqual({ type: 'swallow' });
  });
  it('lets the user rebind and remove', () => {
    const custom = buildKeymap(
      DEFAULT_BINDINGS,
      [
        { key: 'mod+s', command: '-workbench.action.files.save' },
        { key: 'mod+e', command: 'workbench.action.files.save' },
      ],
      'mac',
    );
    expect(resolveKey(custom, ['meta+s'], editor, null)).toEqual({ type: 'swallow' });
    expect(resolveKey(custom, ['meta+e'], editor, null)).toMatchObject({
      command: 'workbench.action.files.save',
    });
  });
});

describe('conflicts', () => {
  it('has none in the defaults of either platform', () => {
    for (const platform of ['mac', 'other'] as const) {
      const extra = platform === 'other' ? NON_MAC_TERMINAL_BINDINGS : [];
      const keymap = buildKeymap([...DEFAULT_BINDINGS, ...extra], [], platform);
      expect([...findConflicts(keymap.bindings)], platform).toEqual([]);
    }
  });
  it('reports two commands on one key and a shadowed sequence', () => {
    const conflicts = findConflicts([
      { key: 'meta+k', command: 'a' },
      { key: 'meta+k meta+s', command: 'b' },
      { key: 'meta+p', command: 'c' },
      { key: 'meta+p', command: 'd' },
    ]);
    expect(conflicts.get('meta+k')).toEqual(['a', 'b']);
    expect(conflicts.get('meta+p')).toEqual(['c', 'd']);
  });
});
