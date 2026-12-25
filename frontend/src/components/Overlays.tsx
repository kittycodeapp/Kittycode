/** Context menu, modal dialog and notifications. */
import { X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { closeMenu, dismissToast, useUi, type Dialog, type Menu } from '../state/ui';
import { AboutWindow } from '../about/AboutWindow';
import { UpdateWindow } from '../update/UpdateWindow';
import { IconButton } from './IconButton';
import { Tick } from './Select';

function ContextMenu() {
  const menu = useUi((state) => state.menu);
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: 0, top: 0 });

  useLayoutEffect(() => {
    if (!menu || !ref.current) return;
    const { offsetWidth, offsetHeight } = ref.current;
    setPosition({
      left: Math.max(8, Math.min(menu.x, window.innerWidth - offsetWidth - 8)),
      top: Math.max(8, Math.min(menu.y, window.innerHeight - offsetHeight - 8)),
    });
    const first =
      ref.current.querySelector<HTMLButtonElement>('button[aria-checked="true"]') ??
      ref.current.querySelector<HTMLButtonElement>('button:not(:disabled)');
    first?.focus();
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const outside = (event: Event) => {
      const target = event.target as Element;
      // The menu bar and a drop-down open and close their menus themselves.
      const own =
        target.closest?.('[data-menubar]') ||
        (menu.anchor && target.closest?.(`[data-menu-anchor="${menu.anchor}"]`));
      if (!ref.current?.contains(target) && !own) closeMenu();
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('blur', closeMenu);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('blur', closeMenu);
    };
  }, [menu]);

  if (!menu) return null;
  const dismiss = (from: Menu) => {
    closeMenu();
    from.returnFocus?.focus();
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') return dismiss(menu);
    if (menu.onStep && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      return menu.onStep(event.key === 'ArrowRight' ? 1 : -1);
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const items = [...ref.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    items[(at + step + items.length) % items.length]?.focus();
  };

  return (
    <div
      ref={ref}
      className="context-menu popup"
      style={{ ...position, minWidth: menu.width }}
      role="menu"
      onKeyDown={onKeyDown}
    >
      {menu.items.map((item, index) =>
        item.separator ? (
          <hr key={index} />
        ) : (
          <button
            key={index}
            role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
            aria-checked={item.checked}
            className={item.danger ? 'danger' : undefined}
            disabled={item.disabled}
            onClick={() => {
              dismiss(menu);
              item.run?.();
            }}
          >
            {item.checked !== undefined && <Tick shown={item.checked} />}
            <span className="menu-label">{item.label}</span>
            {item.shortcut && <kbd>{item.shortcut}</kbd>}
          </button>
        ),
      )}
    </div>
  );
}

function DialogBox({ dialog }: { dialog: Dialog }) {
  const [value, setValue] = useState(dialog.input?.value ?? '');
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const problem = dialog.input?.validate?.(value) ?? null;
  const primary = dialog.buttons.find((b) => b.primary) ?? dialog.buttons.at(-1)!;

  useEffect(() => {
    if (input.current) {
      input.current.focus();
      const dot = value.lastIndexOf('.');
      input.current.setSelectionRange(0, dot > 0 ? dot : value.length);
    } else box.current?.querySelector<HTMLButtonElement>('button.primary, button')?.focus();
    // Only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finish = (button: string | null) => {
    if (problem && button === primary.id) return;
    dialog.resolve({ button, value });
  };

  return (
    <div
      className="modal-backdrop"
      onPointerDown={(e) => e.target === e.currentTarget && finish(null)}
    >
      <div
        ref={box}
        className="dialog popup"
        role="dialog"
        aria-modal="true"
        aria-label={dialog.title}
        onKeyDown={(event) => {
          if (event.key === 'Escape') finish(null);
          if (event.key === 'Enter' && dialog.input) finish(primary.id);
        }}
      >
        <h2>{dialog.title}</h2>
        {dialog.message && <p>{dialog.message}</p>}
        {dialog.input && (
          <>
            <input
              ref={input}
              className="field"
              value={value}
              placeholder={dialog.input.placeholder}
              onChange={(e) => setValue(e.target.value)}
              spellCheck={false}
            />
            <div className="field-error">{value !== dialog.input.value && problem}</div>
          </>
        )}
        <div className="dialog-buttons">
          {dialog.buttons.map((button) => (
            <button
              key={button.id}
              className={`button${button.primary ? ' primary' : ''}${button.danger ? ' danger' : ''}`}
              disabled={button.id === primary.id && problem !== null}
              onClick={() => finish(button.id)}
            >
              {button.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function Toasts() {
  const toasts = useUi((state) => state.toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast popup ${toast.kind}`}>
          <span>{toast.message}</span>
          {toast.actions?.map((action) => (
            <button
              key={action.label}
              className="button small"
              onClick={() => {
                dismissToast(toast.id);
                action.run();
              }}
            >
              {action.label}
            </button>
          ))}
          <IconButton icon={X} label="Dismiss" size={14} onClick={() => dismissToast(toast.id)} />
        </div>
      ))}
    </div>
  );
}

export function Overlays() {
  const dialog = useUi((state) => state.dialog);
  return (
    <>
      <ContextMenu />
      <AboutWindow />
      <UpdateWindow />
      {dialog && <DialogBox key={dialog.title} dialog={dialog} />}
      <Toasts />
    </>
  );
}
