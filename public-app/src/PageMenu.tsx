import { useEffect, useState } from 'react';
import { placesOf, together, type Spot } from './place';

export interface Part { id: string; name: string }

export function goTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

/** Stays in view below the map: the place the charts are about, and the parts of the page. */
export function PageMenu({ parts, groups, place, onPlace }: { parts: Part[]; groups: ReturnType<typeof placesOf>; place: Spot | undefined; onPlace: (id: string) => void }) {
  const here = usePart(parts);
  const all = groups.flatMap((g) => g.items);
  // An instrument chosen on the map can stand where one in the list does.
  const listed = place && (all.find((s) => s.id === place.id) ?? all.find((s) => together(s, place)));
  return (
    <div className="page-menu">
      {place && (
        <label><span>Place</span>
          <select value={listed?.id ?? ''} onChange={(e) => onPlace(e.target.value)}>
            {!listed && <option value="">{place.name}</option>}
            {groups.map(({ label, items }) => (
              <optgroup key={label} label={label}>{items.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>
            ))}
          </select>
        </label>
      )}
      <nav aria-label="Parts of this page">
        {parts.map(({ id, name }) => (
          <a key={id} href={`#${id}`} aria-current={id === here ? 'true' : undefined} onClick={(e) => { e.preventDefault(); goTo(id); }}>{name}</a>
        ))}
      </nav>
    </div>
  );
}

/** The part being read: the last one whose start has passed the upper part of the window. */
function usePart(parts: Part[]): string {
  const [here, set] = useState('');
  const ids = parts.map((p) => p.id).join(' ');
  useEffect(() => {
    let asked = 0;
    const look = () => {
      asked = 0;
      const passed = ids.split(' ').filter((id) => (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) < innerHeight * 0.4);
      set(passed.at(-1) ?? '');
    };
    const soon = () => { asked ||= requestAnimationFrame(look); };
    look();
    addEventListener('scroll', soon, { passive: true });
    addEventListener('resize', soon);
    return () => { cancelAnimationFrame(asked); removeEventListener('scroll', soon); removeEventListener('resize', soon); };
  }, [ids]);
  // On a phone the names scroll sideways: keep the current one in sight.
  useEffect(() => {
    const row = document.querySelector<HTMLElement>('.page-menu nav');
    const link = here ? row?.querySelector<HTMLElement>(`a[href="#${here}"]`) : null;
    if (row) row.scrollLeft = link ? link.offsetLeft - 16 : 0;
  }, [here]);
  return here;
}
