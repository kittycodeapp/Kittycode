/**
 * The cat above the demo window. Its pupils are text cursors: they follow the pointer, and
 * like a cursor they blink when nothing happens.
 */
export function initCat(cat: SVGSVGElement): void {
  const eyes = [...cat.querySelectorAll<SVGGElement>('.eye')];
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let idle = 0;

  const rest = () => cat.classList.toggle('caret', !calm.matches);
  rest();

  addEventListener(
    'pointermove',
    (event) => {
      const box = cat.getBoundingClientRect();
      const dx = event.clientX - (box.left + box.width / 2);
      const dy = event.clientY - (box.top + box.height / 2);
      const distance = Math.hypot(dx, dy) || 1;
      // Far pointers move the pupils all the way, near ones only part of it.
      const reach = Math.min(1, distance / 300);
      const move = `translate(${(dx / distance) * 22 * reach} ${(dy / distance) * 14 * reach})`;
      for (const eye of eyes) eye.setAttribute('transform', move);
      cat.classList.remove('caret');
      clearTimeout(idle);
      idle = window.setTimeout(rest, 1200);
    },
    { passive: true },
  );
}
