/** Renders only the visible rows of a list with fixed row height. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

interface Props {
  count: number;
  rowHeight: number;
  row: (index: number) => ReactNode;
  /** Row to keep in view, for keyboard navigation. */
  reveal?: number;
  className?: string;
  role?: string;
  label?: string;
  onKeyDown?: (event: React.KeyboardEvent) => void;
  onContextMenu?: (event: React.MouseEvent) => void;
}

const OVERSCAN = 8;

export function VirtualList(props: Props) {
  const { count, rowHeight, row, reveal } = props;
  const ref = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 600 });

  useLayoutEffect(() => {
    const element = ref.current!;
    const measure = () => setView({ top: element.scrollTop, height: element.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    element.addEventListener('scroll', measure, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener('scroll', measure);
    };
  }, []);

  useEffect(() => {
    const element = ref.current;
    if (!element || reveal === undefined || reveal < 0) return;
    const top = reveal * rowHeight;
    if (top < element.scrollTop) element.scrollTop = top;
    else if (top + rowHeight > element.scrollTop + element.clientHeight)
      element.scrollTop = top + rowHeight - element.clientHeight;
  }, [reveal, rowHeight]);

  const first = Math.max(0, Math.floor(view.top / rowHeight) - OVERSCAN);
  const last = Math.min(count, Math.ceil((view.top + view.height) / rowHeight) + OVERSCAN);
  const rows = [];
  for (let index = first; index < last; index++) rows.push(row(index));

  return (
    <div
      ref={ref}
      className={`virtual-list ${props.className ?? ''}`}
      role={props.role}
      aria-label={props.label}
      tabIndex={0}
      onKeyDown={props.onKeyDown}
      onContextMenu={props.onContextMenu}
    >
      <div style={{ height: count * rowHeight, position: 'relative' }}>
        <div style={{ transform: `translateY(${first * rowHeight}px)` }}>{rows}</div>
      </div>
    </div>
  );
}
