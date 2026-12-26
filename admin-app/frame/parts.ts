// Picking one part of a dashboard to talk about. The person points at a part and presses "Ask about this", or picks it
// from the list beside the chat. The page is told what the part is called and what it reads, as plain words: nothing
// of the frame itself leaves it, so the seal (src/pages/workspace/Frame.tsx) stays as it is.
export interface Part { n: number; kind: 'hero' | 'panel' | 'number' | 'other'; title: string; text: string }

const NOT_PARTS = '.page-head, .controls, .grid, .note';
const clean = (words: string | null | undefined, most: number) => (words ?? '').replace(/\s+/g, ' ').trim().slice(0, most);

function elements() {
  const found = [...document.querySelectorAll<HTMLElement>('.hero, .panel, .stat, .page > *, .grid > *')]
    .filter((el) => !el.matches(NOT_PARTS) && el.offsetHeight > 24 && el.offsetWidth > 24);
  return found.filter((el) => !found.some((other) => other !== el && other.contains(el)));
}

function partOf(el: HTMLElement, n: number): Part {
  const kind = el.matches('.hero') ? 'hero' : el.matches('.panel') ? 'panel' : el.matches('.stat') ? 'number' : 'other';
  const named = clean(el.querySelector('h2, h3, .stat-label')?.textContent, 120);
  const text = clean(el.innerText, 500);
  return { n, kind, title: named || (kind === 'hero' ? 'The large picture at the top' : text.slice(0, 60) || `Part ${n + 1}`), text };
}

export const parts = () => elements().map(partOf);

/** A ring around the part under the pointer, with a button. `onPick` hears which one was chosen. */
export function offerParts(onPick: (part: Part) => void) {
  const make = (tag: string, name: string) => document.body.appendChild(Object.assign(document.createElement(tag), { className: name, hidden: true }));
  const [chosen, ring] = [make('div', 'part-ring chosen'), make('div', 'part-ring')];
  const button = make('button', 'part-ask') as HTMLButtonElement;
  button.type = 'button';
  button.textContent = 'Ask about this';
  let over: HTMLElement | null = null;
  let marked: number | null = null;
  let on = false;

  const put = (box: HTMLElement, el: HTMLElement | null) => {
    box.hidden = !el;
    if (!el) return;
    const at = el.getBoundingClientRect();
    Object.assign(box.style, { left: `${at.left + scrollX}px`, top: `${at.top + scrollY}px`, width: `${at.width}px`, height: `${at.height}px` });
  };
  const place = () => {
    if (over && !over.isConnected) over = null;
    put(ring, on ? over : null);
    put(chosen, on && marked !== null ? elements()[marked] ?? null : null);
    button.hidden = !on || !over;
    if (!over) return;
    const at = over.getBoundingClientRect();
    // The large picture has its own controls in three corners, so there the button goes beside the zoom.
    const hero = over.querySelector('.sea .zoom');
    Object.assign(button.style, {
      left: hero ? `${hero.getBoundingClientRect().right + scrollX + 8}px` : `${at.right + scrollX - button.offsetWidth - 8}px`,
      top: `${at.top + scrollY + (hero ? 10 : -14)}px`, // on the edge of a card, clear of its title
    });
  };
  document.addEventListener('pointerover', (event) => {
    const target = event.target as Element;
    if (!on || target === button) return;
    over = elements().find((el) => el.contains(target)) ?? null;
    place();
  });
  document.documentElement.addEventListener('pointerleave', (event) => {
    if (event.pointerType !== 'mouse') return; // a finger that is lifted has "left", and still has to reach the button
    over = null;
    place();
  });
  button.addEventListener('click', () => {
    const n = over ? elements().indexOf(over) : -1;
    if (n >= 0) onPick(partOf(over!, n));
  });
  new ResizeObserver(place).observe(document.body);

  return {
    offer(yes: boolean) {
      on = yes;
      over = null;
      place();
    },
    mark(n: number | null) {
      marked = n;
      place();
      if (n !== null) elements()[n]?.scrollIntoView({ block: 'nearest' });
    },
  };
}
