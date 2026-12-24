/** A draggable divider. `onMove` receives the distance from where the drag started. */
export function Splitter({
  direction,
  onStart,
  onMove,
  onReset,
}: {
  direction: 'vertical' | 'horizontal';
  onStart: () => void;
  onMove: (delta: number) => void;
  onReset?: () => void;
}) {
  const down = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const element = event.currentTarget;
    const vertical = direction === 'vertical';
    const start = vertical ? event.clientX : event.clientY;
    onStart();
    element.setPointerCapture(event.pointerId);
    element.classList.add('active');
    const move = (e: PointerEvent) => onMove((vertical ? e.clientX : e.clientY) - start);
    const up = () => {
      element.classList.remove('active');
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', up);
      element.removeEventListener('pointercancel', up);
    };
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', up);
    element.addEventListener('pointercancel', up);
  };
  return (
    <div
      role="separator"
      aria-orientation={direction}
      className={`splitter ${direction}`}
      onPointerDown={down}
      onDoubleClick={onReset}
    />
  );
}
