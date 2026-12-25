/** Loads key bindings and turns key presses into commands. */
import { create } from 'zustand';
import { api } from '../ipc';
import { reportError } from '../state/ui';
import {
  DEFAULT_BINDINGS,
  MAC_TERMINAL_BINDINGS,
  NON_MAC_TERMINAL_BINDINGS,
  PANEL_TERMINAL_COMMANDS,
  TERMINAL_PASSTHROUGH,
} from './defaults';
import { buildKeymap, resolveKey, type Binding, type KeyContext, type Keymap } from './keybindings';
import { eventToChords, formatBinding, type Platform } from './keys';
import { executeCommand, getCommand } from './registry';

interface KeymapState {
  platform: Platform;
  user: Binding[];
  keymap: Keymap;
  /** Set when keybindings.json could not be read; we then never overwrite it. */
  broken: boolean;
  /** First stroke of a two stroke binding that was just pressed. */
  pending: string | null;
}

export const defaultsFor = (platform: Platform): Binding[] => [
  ...DEFAULT_BINDINGS,
  ...(platform === 'mac' ? MAC_TERMINAL_BINDINGS : NON_MAC_TERMINAL_BINDINGS),
];

export const useKeymap = create<KeymapState>(() => ({
  platform: 'other',
  user: [],
  keymap: buildKeymap(defaultsFor('other'), [], 'other'),
  broken: false,
  pending: null,
}));

export function isBinding(value: unknown): value is Binding {
  const entry = value as Partial<Binding> | null;
  return typeof entry?.key === 'string' && typeof entry.command === 'string';
}

export async function loadKeybindings(platform: Platform): Promise<void> {
  let user: Binding[] = [];
  let broken = false;
  try {
    const file: unknown = await api.configLoad('keybindings');
    if (Array.isArray(file)) user = file.filter(isBinding);
  } catch (error) {
    broken = true;
    reportError(error, 'Keyboard shortcuts were not loaded');
  }
  useKeymap.setState({
    platform,
    user,
    broken,
    keymap: buildKeymap(defaultsFor(platform), user, platform),
  });
}

export async function saveKeybindings(user: Binding[]): Promise<void> {
  const { platform, broken } = useKeymap.getState();
  if (broken) throw new Error('Fix keybindings.json before changing shortcuts here.');
  useKeymap.setState({ user, keymap: buildKeymap(defaultsFor(platform), user, platform) });
  await api.configSave('keybindings', user);
}

/** The label shown next to a command in menus, the palette and the welcome page. */
export function keybindingLabel(command: string): string {
  const { keymap, platform } = useKeymap.getState();
  const binding = keymap.bindings.filter((b) => b.command === command).at(-1);
  // The list is ordered, so for a command with several defaults the first reads best.
  const first = keymap.bindings.find((b) => b.command === command);
  const user = useKeymap.getState().user.some((b) => b.command === command);
  const shown = user ? binding : first;
  return shown ? formatBinding(shown.key, platform) : '';
}

function contextOf(target: EventTarget | null, debugging: boolean): KeyContext {
  const element = target instanceof Element ? target : null;
  return {
    editor: !!element?.closest('.monaco-editor'),
    terminal: !!element?.closest('.xterm'),
    explorer: !!element?.closest('[data-context="explorer"]'),
    debugging,
  };
}

let recording = false;

/** While a shortcut is being recorded, key presses must not run the commands bound to them. */
export function setRecordingShortcut(value: boolean): void {
  recording = value;
}

/**
 * Installs the window wide key handler. It runs in the capture phase so that the IDE's
 * bindings win over those of the editor and the terminal.
 */
export function installKeyHandler(isDebugging: () => boolean): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const reset = () => {
    clearTimeout(timer);
    useKeymap.setState({ pending: null });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.isComposing || recording) return;
    const element = event.target as Element | null;
    // Dialogs, menus and lists that steer themselves handle their own keys.
    if (element?.closest?.('.dialog, .context-menu, .palette, [data-capture-keys]')) return;
    const { keymap, pending, platform } = useKeymap.getState();
    const chords = eventToChords(event);
    if (!chords.length) return;
    const context = contextOf(event.target, isDebugging());

    // Text fields keep their own editing keys, also the ones inside the editor (find,
    // rename). The editor's own hidden text areas are not text fields in that sense.
    const textField =
      !context.terminal &&
      !!element?.closest?.('input, textarea, select') &&
      !element.matches('.inputarea, .ime-text-area');

    const result = resolveKey(keymap, chords, context, pending);
    if (pending) reset();
    if (result.type === 'pass') return;
    if (
      result.type === 'run' &&
      element?.closest?.('.agent-run') &&
      PANEL_TERMINAL_COMMANDS.includes(result.command)
    )
      return;
    if (
      result.type === 'run' &&
      context.terminal &&
      platform !== 'mac' &&
      chords[0]!.startsWith('ctrl+') &&
      !chords[0]!.includes('shift') &&
      !keymap.bindings.some((b) => b.when === 'terminal' && b.command === result.command) &&
      !TERMINAL_PASSTHROUGH.includes(result.command)
    )
      return;
    if (result.type === 'run' && textField) {
      const editing = ['mod+a', 'mod+c', 'mod+v', 'mod+x', 'mod+z'];
      const modifier = platform === 'mac' ? 'meta' : 'ctrl';
      if (editing.some((k) => chords.includes(k.replace('mod', modifier)))) return;
    }
    if (result.type === 'run' && !getCommand(result.command)) return;

    event.preventDefault();
    event.stopPropagation();
    if (result.type === 'run') void executeCommand(result.command);
    else if (result.type === 'pending') {
      useKeymap.setState({ pending: result.prefix });
      timer = setTimeout(reset, 4000);
    }
  };
  window.addEventListener('keydown', onKeyDown, true);
  return () => window.removeEventListener('keydown', onKeyDown, true);
}
