/** No switch without effect and no key or menu entry without a command behind it. */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BINDINGS,
  MAC_TERMINAL_BINDINGS,
  NON_MAC_TERMINAL_BINDINGS,
  TERMINAL_PASSTHROUGH,
} from '../src/commands/defaults';
import { SETTINGS } from '../src/settings/schema';

const root = resolve(__dirname, '../..');

const sources = (folder: string): { path: string; text: string }[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) ? [{ path, text: readFileSync(path, 'utf8') }] : [];
  });

const scripts = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return scripts(path);
    return entry.name.endsWith('.js') ? [readFileSync(path, 'utf8')] : [];
  });

const all = sources(join(root, 'frontend/src'));

/** Command ids as they appear where commands are registered. */
/** `['editor.action.x', 'Title']` rows: commands the editor itself implements. */
const editorCommands = [
  ...readFileSync(join(root, 'frontend/src/app/commands.ts'), 'utf8')
    .split('const EDITOR_COMMANDS')[1]!
    .split('\n];')[0]!
    .matchAll(/^\s*\['([\w.]+)', /gm),
].map((match) => match[1]!);

const registered = new Set([
  ...editorCommands,
  ...all
    .filter(({ path }) => !path.endsWith('commands/defaults.ts'))
    .flatMap(({ text }) =>
      [...text.matchAll(/(?:\bcommand\(|\bid:)\s*'([\w.]+)'/g)].map((match) => match[1]!),
    ),
]);

describe('wiring', () => {
  it('reads every setting somewhere', () => {
    const users = all.filter(({ path }) => !path.endsWith('settings/schema.ts'));
    const unread = SETTINGS.map((s) => s.key).filter(
      (key) =>
        // The server paths are read by a name put together from the server's id.
        !key.startsWith('lsp.path.') && !users.some(({ text }) => text.includes(`'${key}'`)),
    );
    expect(unread).toEqual([]);
    expect(users.some(({ text }) => text.includes('`lsp.path.${'))).toBe(true);
  });

  // The shortcuts the requirements ask for, as they are on macOS.
  it('binds the expected macOS shortcuts', () => {
    const expected: Record<string, string> = {
      'mod+shift+p': 'workbench.action.showCommands',
      'mod+p': 'workbench.action.quickOpen',
      'mod+s': 'workbench.action.files.save',
      'mod+shift+s': 'workbench.action.files.saveAs',
      'mod+w': 'workbench.action.closeActiveEditor',
      'mod+shift+t': 'workbench.action.reopenClosedEditor',
      'mod+b': 'workbench.action.toggleSidebarVisibility',
      'mod+j': 'workbench.action.togglePanel',
      'mod+shift+e': 'workbench.view.explorer',
      'mod+shift+f': 'workbench.view.search',
      'mod+f': 'actions.find',
      'mod+h': 'editor.action.startFindReplaceAction',
      'mod+/': 'editor.action.commentLine',
      'mod+d': 'editor.action.addSelectionToNextFindMatch',
      'mod+shift+k': 'editor.action.deleteLines',
      'alt+up': 'editor.action.moveLinesUpAction',
      'alt+down': 'editor.action.moveLinesDownAction',
      'shift+alt+up': 'editor.action.copyLinesUpAction',
      'shift+alt+down': 'editor.action.copyLinesDownAction',
      f12: 'editor.action.revealDefinition',
      'shift+f12': 'editor.action.goToReferences',
      f5: 'workbench.action.debug.start',
      'shift+f5': 'workbench.action.debug.stop',
      'mod+shift+n': 'workbench.action.newWindow',
      'mod+,': 'workbench.action.openSettings',
    };
    const bound = DEFAULT_BINDINGS.map((b) => `${b.key} ${b.command}`);
    for (const [key, command] of Object.entries(expected))
      expect(bound, key).toContain(`${key} ${command}`);
  });

  it('binds keys only to commands that exist', () => {
    const bound = [...DEFAULT_BINDINGS, ...MAC_TERMINAL_BINDINGS, ...NON_MAC_TERMINAL_BINDINGS].map(
      (binding) => binding.command,
    );
    const unknown = [...bound, ...TERMINAL_PASSTHROUGH].filter((id) => !registered.has(id));
    expect([...new Set(unknown)]).toEqual([]);
  });

  it('forwards only actions that the editor has', () => {
    const monaco = scripts(join(root, 'node_modules/monaco-editor/esm/vs')).join('\n');
    expect(editorCommands.length).toBeGreaterThan(30);
    expect(editorCommands.filter((id) => !monaco.includes(`'${id}'`))).toEqual([]);
  });

  it('lists only commands that exist in the macOS menu', () => {
    const menu = readFileSync(join(root, 'apps/desktop/src-tauri/src/menu.rs'), 'utf8');
    const ids = [...menu.matchAll(/(?:\bitem|with_id)\("([\w.]+)"/g)].map((match) => match[1]!);
    expect(ids.length).toBeGreaterThan(10);
    expect(ids.filter((id) => !registered.has(id))).toEqual([]);
  });
});
