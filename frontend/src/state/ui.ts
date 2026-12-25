/** Transient interface state: dialogs, notifications, menus and the command palette. */
import { create } from 'zustand';
import { errorMessage } from '../lib/errors';

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'warning' | 'error';
  message: string;
  actions?: { label: string; run: () => void }[];
}

export interface MenuItem {
  label: string;
  run?: () => void;
  shortcut?: string;
  disabled?: boolean;
  danger?: boolean;
  separator?: boolean;
  /** Set for entries of a choice: the chosen one is ticked. */
  checked?: boolean;
}

export interface Menu {
  x: number;
  y: number;
  items: MenuItem[];
  /** Which button of the menu bar opened it. */
  owner?: number;
  /** Which drop-down opened it, so that the same button closes it again. */
  anchor?: string;
  /** At least this wide: a drop-down's list is not narrower than its button. */
  width?: number;
  /** Gets the keyboard back before an item runs, so that it acts where the person was. */
  returnFocus?: HTMLElement | null;
  /** Moves to the neighbouring menu of the bar, with the left and right arrows. */
  onStep?: (step: 1 | -1) => void;
}

export interface Dialog {
  title: string;
  message?: string;
  input?: { value: string; placeholder?: string; validate?: (value: string) => string | null };
  buttons: { id: string; label: string; primary?: boolean; danger?: boolean }[];
  resolve: (result: { button: string | null; value: string }) => void;
}

export interface PickItem {
  id: string;
  label: string;
  detail?: string;
}

export interface PaletteState {
  /** Text the palette opens with; `>` selects commands, `:` a line, `@` a symbol. */
  initial: string;
  /** A fixed list to choose from, used for quick picks. */
  pick?: {
    placeholder: string;
    items: PickItem[];
    resolve: (id: string | null) => void;
    /** Called while moving through the list, for live previews. */
    preview?: (id: string) => void;
    selected?: string;
  };
}

interface UiState {
  toasts: Toast[];
  menu: Menu | null;
  dialog: Dialog | null;
  palette: PaletteState | null;
}

export const useUi = create<UiState>(() => ({
  toasts: [],
  menu: null,
  dialog: null,
  palette: null,
}));

let toastId = 0;

export function dismissToast(id: number) {
  useUi.setState((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
}

export function notify(
  message: string,
  kind: Toast['kind'] = 'info',
  actions?: Toast['actions'],
): void {
  const id = ++toastId;
  useUi.setState((state) => ({
    toasts: [...state.toasts.slice(-3), { id, kind, message, actions }],
  }));
  if (!actions) setTimeout(() => dismissToast(id), kind === 'error' ? 9000 : 4500);
}

export function reportError(error: unknown, context?: string): void {
  const message = errorMessage(error);
  console.error(context ?? 'error', error);
  notify(context ? `${context}: ${message}` : message, 'error');
}

export function showMenu(event: { clientX: number; clientY: number }, items: MenuItem[]) {
  useUi.setState({ menu: { x: event.clientX, y: event.clientY, items } });
}

export function closeMenu() {
  useUi.setState({ menu: null });
}

export function openMenu(menu: Menu) {
  useUi.setState({ menu });
}

function openDialog(dialog: Omit<Dialog, 'resolve'>) {
  return new Promise<{ button: string | null; value: string }>((resolve) => {
    useUi.getState().dialog?.resolve({ button: null, value: '' });
    useUi.setState({
      dialog: {
        ...dialog,
        resolve: (result) => {
          useUi.setState({ dialog: null });
          resolve(result);
        },
      },
    });
  });
}

export async function choose(
  title: string,
  message: string,
  buttons: Dialog['buttons'],
): Promise<string | null> {
  return (await openDialog({ title, message, buttons })).button;
}

export async function confirm(
  title: string,
  message: string,
  label = 'OK',
  danger = false,
): Promise<boolean> {
  const button = await choose(title, message, [
    { id: 'cancel', label: 'Cancel' },
    { id: 'ok', label, primary: !danger, danger },
  ]);
  return button === 'ok';
}

export async function prompt(
  title: string,
  options: {
    value?: string;
    placeholder?: string;
    message?: string;
    validate?: (value: string) => string | null;
  } = {},
): Promise<string | null> {
  const result = await openDialog({
    title,
    message: options.message,
    input: {
      value: options.value ?? '',
      placeholder: options.placeholder,
      validate: options.validate,
    },
    buttons: [
      { id: 'cancel', label: 'Cancel' },
      { id: 'ok', label: 'OK', primary: true },
    ],
  });
  return result.button === 'ok' ? result.value : null;
}

export function openPalette(initial = '') {
  useUi.getState().palette?.pick?.resolve(null);
  useUi.setState({ palette: { initial } });
}

export function closePalette() {
  useUi.getState().palette?.pick?.resolve(null);
  useUi.setState({ palette: null });
}

export function quickPick(
  placeholder: string,
  items: PickItem[],
  options: { preview?: (id: string) => void; selected?: string } = {},
): Promise<string | null> {
  return new Promise((resolve) => {
    useUi.getState().palette?.pick?.resolve(null);
    let done = false;
    useUi.setState({
      palette: {
        initial: '',
        pick: {
          placeholder,
          items,
          ...options,
          resolve: (id) => {
            if (done) return;
            done = true;
            resolve(id);
          },
        },
      },
    });
  });
}
