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
 * One button that shows File, Edit, View and so on beside itself. The buttons never take the
 * keyboard, so that an entry such as Copy still finds the place it is meant for.
 */
export function MenuBar() {
  const open = useUi((state) => state.menu?.owner);
  const bar = useRef<HTMLElement>(null);

  const show = (index: number, returnFocus: HTMLElement | null) => {
    // The names are laid out while they are hidden, so they can be measured before they show.
    const names = bar.current!.querySelectorAll('.menu-title');
    const { left, bottom } = names[index]!.getBoundingClientRect();
    openMenu({
      x: left,
      y: bottom + 5,
      owner: index,
      returnFocus,
      items: itemsOf(index),
      onStep: (step) => show((index + step + MENUS.length) % MENUS.length, returnFocus),
    });
  };
  const before = () =>
    useUi.getState().menu?.returnFocus ?? (document.activeElement as HTMLElement | null);

  return (
    <nav
      ref={bar}
      className={`menu-bar${open === undefined ? '' : ' open'}`}
      aria-label="Menu"
      data-menubar
    >
      <span className="menu-button" onMouseDown={(event) => event.preventDefault()}>
        <IconButton
          icon={MenuIcon}
          label="Menu"
          aria-haspopup="menu"
          aria-expanded={open !== undefined}
          onClick={() => (open === undefined ? show(0, before()) : closeMenu())}
        />
      </span>
      <div className="menu-names">
        {MENUS.map((menu, index) => (
          <button
            key={menu.title}
            className="menu-title"
            aria-haspopup="menu"
            aria-expanded={open === index}
            onMouseDown={(event) => event.preventDefault()}
            onPointerEnter={() => {
              if (open !== undefined && open !== index) show(index, before());
            }}
            // The pointer on its way here has already opened it: a click must not shut it.
            onClick={() => show(index, before())}
          >
            {menu.title}
          </button>
        ))}
      </div>
    </nav>
  );
}
