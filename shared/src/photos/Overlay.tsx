import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import type { Shift, Tone } from '../api-types';
import { photoUrl } from './photo';
import './photos.css';

export type Mode = 'slide' | 'fade' | 'flip' | 'difference';
export const MODES: { id: Mode; name: string; about: string }[] = [
  { id: 'slide', name: 'Slide', about: 'Drag the line across the picture.' },
  { id: 'fade', name: 'Fade', about: 'Drag to melt one photo into the other.' },
  { id: 'flip', name: 'Flip', about: 'The two take turns. Whatever moved will jump.' },
  { id: 'difference', name: 'Difference', about: 'Black is the same in both. Anything bright has changed.' },
];
export const NO_SHIFT = { x: 0, y: 0, scale: 1, turn: 0 };
export const NO_TONE = { brightness: 1, contrast: 1 };

export interface Layer {
  url: string | null;
  label: string;
  /** A whole buoy picture still has NOAA's line of text under it. Small copies and averages have not. */
  captioned: boolean;
}
interface Props {
  first: Layer;
  second: Layer;
  mode: Mode;
  /** Which of a buoy's six views to look at, from 0. Null for a camera with one view. */
  view: number | null;
  shift?: Partial<Shift>;
  tone?: Partial<Tone>;
}

/** Two photos in one frame, the second laid over the first. */
export function Overlay({ first, second, mode, view, shift, tone }: Props) {
  const [amount, setAmount] = useState(0.5);
  const [turn, setTurn] = useState(false);
  const [flipping, setFlipping] = useState(true);
  const frame = useRef<HTMLDivElement>(null);
  const s = { ...NO_SHIFT, ...shift };
  const t = { ...NO_TONE, ...tone };

  useEffect(() => {
    if (mode !== 'flip' || !flipping) return;
    const timer = setInterval(() => setTurn((now) => !now), 1100);
    return () => clearInterval(timer);
  }, [mode, flipping]);

  const at = (event: PointerEvent) => {
    const box = frame.current!.getBoundingClientRect();
    setAmount(Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1));
  };
  const drags = mode === 'slide' || mode === 'fade';
  const keys = (event: KeyboardEvent) => {
    const step = { ArrowLeft: -0.02, ArrowDown: -0.02, ArrowRight: 0.02, ArrowUp: 0.02, PageDown: -0.1, PageUp: 0.1, Home: -1, End: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    setAmount((now) => Math.min(Math.max(now + step, 0), 1));
  };
  const over: CSSProperties = mode === 'slide' ? { clipPath: `inset(0 0 0 ${amount * 100}%)` }
    : mode === 'fade' ? { opacity: amount }
    : mode === 'flip' ? { opacity: turn ? 1 : 0 }
    : { mixBlendMode: 'difference' };
  const laid: CSSProperties = {
    transform: `translate(${s.x * 100}%, ${s.y * 100}%) rotate(${s.turn}deg) scale(${s.scale})`,
    filter: t.brightness !== 1 || t.contrast !== 1 ? `brightness(${t.brightness}) contrast(${t.contrast})` : undefined,
  };
  // In "slide" the second photo is on the right of the line, so its label is too.
  return (
    <div className="overlay">
      <div ref={frame} className="overlay-frame" data-mode={mode} data-drags={drags}
        onPointerDown={(event) => { if (drags && event.isPrimary) { event.currentTarget.setPointerCapture(event.pointerId); at(event); } }}
        onPointerMove={(event) => { if (drags && event.currentTarget.hasPointerCapture(event.pointerId)) at(event); }}>
        <div className="overlay-pictures">
          <Picture layer={first} view={view} />
          <div className="overlay-over" style={over}><div style={laid}><Picture layer={second} view={view} /></div></div>
        </div>
        {(mode !== 'flip' || !turn) && <span className="overlay-label" data-side="first">{first.label}</span>}
        {(mode !== 'flip' || turn) && <span className="overlay-label" data-side="second">{second.label}</span>}
        {mode === 'slide' && <span className="overlay-line" style={{ left: `${amount * 100}%` }} aria-hidden="true"><i /></span>}
        {drags && (
          <span className="overlay-handle" role="slider" tabIndex={0} aria-label={mode === 'slide' ? 'Where the two photos meet' : 'How much of the second photo shows'}
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(amount * 100)} onKeyDown={keys}
            style={{ left: `${amount * 100}%` }} data-shown={mode === 'fade'} />
        )}
      </div>
      <p className="overlay-about">
        <span>{MODES.find((m) => m.id === mode)!.about}</span>
        {mode === 'flip' && <button type="button" onClick={() => setFlipping(!flipping)}>{flipping ? 'Pause' : 'Go on'}</button>}
      </p>
    </div>
  );
}

export function Picture({ layer, view }: { layer: Layer; view: number | null }) {
  // The last picture stays up until the next has arrived, so stepping through days does not blink.
  const [shown, setShown] = useState<Layer | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
    if (!layer.url) return;
    let current = true;
    const picture = new Image();
    picture.crossOrigin = 'anonymous';
    picture.src = photoUrl(layer.url);
    picture.decode().then(() => current && setShown(layer)).catch(() => current && setFailed(true));
    return () => { current = false; };
  }, [layer.url, layer.captioned]);
  if (failed) return <p className="overlay-missing">This photo could not be loaded.</p>;
  if (!shown?.url) return null;
  const strip: CSSProperties | undefined = view === null ? undefined
    : { width: '600%', left: `${-100 * view}%`, height: shown.captioned ? `${100 / 0.9}%` : '100%', objectFit: 'fill' };
  return <img className="overlay-picture" src={photoUrl(shown.url)} crossOrigin="anonymous" alt={layer.label} draggable={false} style={strip} />;
}

/** The buttons that choose how two photos are compared. */
export function ModePicker({ mode, onMode }: { mode: Mode; onMode: (mode: Mode) => void }) {
  return (
    <div className="segments" role="group" aria-label="How to compare">
      {MODES.map((m) => <button key={m.id} type="button" aria-pressed={m.id === mode} onClick={() => onMode(m.id)}>{m.name}</button>)}
    </div>
  );
}

export function ViewPicker({ view, onView }: { view: number; onView: (view: number) => void }) {
  return (
    <div className="segments" role="group" aria-label="Which way the buoy looks">
      {[0, 1, 2, 3, 4, 5].map((n) => <button key={n} type="button" aria-pressed={n === view} aria-label={`View ${n + 1} of 6`} onClick={() => onView(n)}>{n + 1}</button>)}
    </div>
  );
}
