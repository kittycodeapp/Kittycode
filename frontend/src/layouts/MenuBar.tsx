import { Menu as MenuIcon } from 'lucide-react';
import { useRef } from 'react';
import { executeCommand, getCommand } from '../commands/registry';
import { keybindingLabel } from '../commands/service';
import { formatBinding, type Platform } from '../commands/keys';
import { IconButton } from '../components/IconButton';
import { closeMenu, openMenu, useUi, type MenuItem } from '../state/ui';
import { MENUS } from './menus';

/** Keys the web view handles itself, so that the keymap does not list them. */
const NATIVE_KEYS: Record<string, string> = {
  'editor.action.clipboardCutAction': 'mod+x',
  'editor.action.clipboardCopyAction': 'mod+c',
  'editor.action.clipboardPasteAction': 'mod+v',
  'editor.action.selectAll': 'mod+a',
};

function itemsOf(index: number): MenuItem[] {
  const platform: Platform = 'other';
  return MENUS[index]!.items.map((id) => {
    if (id === '-') return { label: '', separator: true };
    const command = getCommand(id);
    const native = NATIVE_KEYS[id];
    return {
      label: command?.title ?? id,
      shortcut: native ? formatBinding(native, platform) : keybindingLabel(id),
      disabled: !command || command.enabled?.() === false,
      run: () => void executeCommand(id),
    };
  });
}

/**
 * File, Edit, View and so on. The buttons never take the keyboard, so that an entry such as
 * Copy still finds the place it is meant for.
 */
export function MenuBar() {
  const open = useUi((state) => state.menu?.owner);
  const bar = useRef<HTMLElement>(null);

  const show = (index: number, anchor: Element, returnFocus: HTMLElement | null) => {
    const { left, bottom } = anchor.getBoundingClientRect();
    openMenu({
      x: left,
      y: bottom + 2,
      owner: index,
      returnFocus,
      items: itemsOf(index),
      onStep: (step) => {
        const next = (index + step + MENUS.length) % MENUS.length;
        const button = bar.current?.querySelectorAll('.menu-title')[next];
        if (button) show(next, button, returnFocus);
      },
    });
  };
  const before = () =>
    useUi.getState().menu?.returnFocus ?? (document.activeElement as HTMLElement | null);

  return (
    <nav ref={bar} className="menu-bar" aria-label="Menu" data-menubar data-tauri-drag-region>
      {MENUS.map((menu, index) => (
        <button
          key={menu.title}
          className="menu-title"
          aria-haspopup="menu"
          aria-expanded={open === index}
          onMouseDown={(event) => event.preventDefault()}
          onPointerEnter={(event) => {
            if (open !== undefined && open !== index) show(index, event.currentTarget, before());
          }}
          onClick={(event) => {
            if (open === index) closeMenu();
            else show(index, event.currentTarget, before());
          }}
        >
          {menu.title}
        </button>
      ))}
      {/* Where the window is too narrow for the names, one button lists them. */}
      <span className="menu-compact" onMouseDown={(event) => event.preventDefault()}>
        <IconButton
          icon={MenuIcon}
          label="Menu"
          onClick={() => {
            const anchor = bar.current!.querySelector('.menu-compact')!;
            const returnFocus = before();
            const { left, bottom } = anchor.getBoundingClientRect();
            openMenu({
              x: left,
              y: bottom + 2,
              returnFocus,
              items: MENUS.map((menu, index) => ({
                label: menu.title,
                run: () => show(index, anchor, returnFocus),
              })),
            });
          }}
        />
      </span>
    </nav>
  );
}
