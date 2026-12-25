import { Check, ChevronDown } from 'lucide-react';
import { useId, type MouseEvent, type KeyboardEvent } from 'react';
import { closeMenu, openMenu, useUi } from '../state/ui';

export interface Option {
  value: string;
  label: string;
}

/**
 * A drop-down that opens the application's own menu. The system's `select` draws its list in the
 * look of the operating system, which no theme can reach.
 */
export function Select({
  value,
  options,
  onChange,
  label,
  id,
  compact,
  disabled,
  placeholder = '',
}: {
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  /** What the control chooses, for those who cannot see where it stands. */
  label?: string;
  id?: string;
  compact?: boolean;
  disabled?: boolean;
  placeholder?: string;
}) {
  const anchor = useId();
  const open = useUi((state) => state.menu?.anchor === anchor);
  const current = options.find((option) => option.value === value)?.label ?? placeholder;

  const show = (event: MouseEvent<HTMLButtonElement> | KeyboardEvent<HTMLButtonElement>) => {
    const button = event.currentTarget;
    const { left, bottom, width } = button.getBoundingClientRect();
    openMenu({
      x: left,
      y: bottom + 4,
      width,
      anchor,
      returnFocus: button,
      items: options.map((option) => ({
        label: option.label,
        checked: option.value === value,
        run: () => onChange(option.value),
      })),
    });
  };

  return (
    <button
      type="button"
      id={id}
      className={`select${compact ? ' compact' : ''}`}
      aria-label={label}
      aria-haspopup="menu"
      aria-expanded={open}
      data-menu-anchor={anchor}
      data-value={value}
      disabled={disabled}
      title={current}
      onClick={(event) => (open ? closeMenu() : show(event))}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        event.preventDefault();
        show(event);
      }}
    >
      <span className="ellipsis">{current}</span>
      <ChevronDown size={14} aria-hidden />
    </button>
  );
}

/** The tick in front of the chosen entry of a menu. */
export function Tick({ shown }: { shown: boolean }) {
  return <span className="menu-tick">{shown && <Check size={14} aria-hidden />}</span>;
}
