/**
 * Pointer based drag and drop inside the window. HTML5 drag and drop is not used because the
 * webview reserves it for files dragged in from the operating system.
 */
import { useCallback, useRef } from 'react';

export interface DragPayload {
  kind: 'tab' | 'file' | 'view';
  label: string;
  data: Record<string, string>;
}

export interface Point {
  x: number;
  y: number;
}

interface Target {
  accepts: DragPayload['kind'][];
  drop: (payload: DragPayload, point: Point) => void;
  hover?: (payload: DragPayload, point: Point) => void;
}

const targets = new WeakMap<Element, Target>();

function find(x: number, y: number, kind: DragPayload['kind']) {
  for (let el = document.elementFromPoint(x, y); el; el = el.parentElement) {
    const target = targets.get(el);
    if (target?.accepts.includes(kind)) return { element: el, target };
  }
  return null;
}

export function beginDrag(event: React.PointerEvent, payload: DragPayload): void {
  if (event.button !== 0) return;
  const origin = { x: event.clientX, y: event.clientY };
  let ghost: HTMLElement | null = null;
  let hovered: Element | null = null;

  const clearHover = () => {
    hovered?.classList.remove('drop-hover');
    (hovered as HTMLElement | null)?.removeAttribute('data-drop-side');
    hovered = null;
  };
  const move = (e: PointerEvent) => {
    if (!ghost) {
      if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) < 5) return;
      ghost = document.createElement('div');
      ghost.className = 'drag-ghost';
      ghost.textContent = payload.label;
      document.body.append(ghost);
      document.body.classList.add('dragging');
    }
    ghost.style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 8}px)`;
    const found = find(e.clientX, e.clientY, payload.kind);
    if (found?.element !== hovered) {
      clearHover();
      hovered = found?.element ?? null;
      hovered?.classList.add('drop-hover');
    }
    found?.target.hover?.(payload, { x: e.clientX, y: e.clientY });
  };
  const end = (e: PointerEvent) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    clearHover();
    if (!ghost) return;
    ghost.remove();
    document.body.classList.remove('dragging');
    // The click that follows a drag must not activate what it lands on.
    const swallow = (click: MouseEvent) => click.stopPropagation();
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
    if (e.type === 'pointerup') {
      const found = find(e.clientX, e.clientY, payload.kind);
      found?.target.drop(payload, { x: e.clientX, y: e.clientY });
    }
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

/** Returns a ref that turns an element into a drop target. */
export function useDrop(target: Target): (element: Element | null) => void {
  const latest = useRef(target);
  latest.current = target;
  return useCallback((element: Element | null) => {
    if (!element) return;
    targets.set(element, {
      accepts: latest.current.accepts,
      drop: (payload, point) => latest.current.drop(payload, point),
      hover: (payload, point) => latest.current.hover?.(payload, point),
    });
  }, []);
}
