import { useSyncExternalStore } from 'react';

/** How fast things play, as it is shown and as it is said. One choice for everything on the site, kept for the next visit. */
const SPEEDS: [number, string, string][] = [
  [0.125, '⅛', 'One eighth of normal speed'], [0.25, '¼', 'Quarter speed'], [0.5, '½', 'Half speed'],
  [1, '1', 'Normal speed'], [2, '2', '2 times normal speed'], [4, '4', '4 times normal speed'],
];
const KEY = 'play-speed';
const listeners = new Set<() => void>();
let speed: number = 1;
try {
  const kept = Number(localStorage.getItem(KEY));
  if (SPEEDS.some(([s]) => s === kept)) speed = kept;
} catch { /* a browser that keeps nothing plays at normal speed */ }

export const useSpeed = () => useSyncExternalStore((changed) => { listeners.add(changed); return () => listeners.delete(changed); }, () => speed);
function choose(to: number) {
  speed = to;
  try { localStorage.setItem(KEY, String(to)); } catch { /* it still holds for this visit */ }
  listeners.forEach((changed) => changed());
}

/** The play button, and beside it the speeds. */
export function Player({ playing, onToggle, label = 'Play' }: { playing: boolean; onToggle: () => void; label?: string }) {
  const now = useSpeed();
  return (
    <div className="player">
      <button type="button" className="play" onClick={onToggle}>
        <svg viewBox="0 0 16 16" aria-hidden="true">{playing ? <path d="M3 2h4v12H3zM9 2h4v12H9z" /> : <path d="M3 1.5v13l11-6.5z" />}</svg>
        {playing ? 'Pause' : label}
      </button>
      <div className="switch speeds" role="group" aria-label="Speed">
        {SPEEDS.map(([s, shown, said]) => <button key={s} type="button" aria-pressed={s === now} aria-label={said} onClick={() => choose(s)}>{shown}×</button>)}
      </div>
    </div>
  );
}
