import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { photoUrl } from '@nanoos/shared';

const DRIFT = 14; // pixels a second

/** A buoy's six views in one long strip that goes round and round. Drag it to look about. */
export function Panorama({ src, label, still }: { src: string; label: string; still: boolean }) {
  const frame = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const at = useRef(0);
  const held = useRef<{ x: number; from: number } | null>(null);
  const [drifting, setDrifting] = useState(!still);
  const [ready, setReady] = useState(false);

  const draw = () => {
    const round = strip.current!.scrollWidth / 2;
    if (round) strip.current!.style.transform = `translateX(${-(((at.current % round) + round) % round)}px)`;
  };
  useEffect(() => {
    if (!drifting || !ready) return;
    let last = performance.now();
    let next = requestAnimationFrame(function step(now) {
      if (!held.current) at.current += (Math.min(now - last, 100) / 1000) * DRIFT;
      last = now;
      draw();
      next = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(next);
  }, [drifting, ready]);

  const grab = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    held.current = { x: event.clientX, from: at.current };
    setDrifting(false);
  };
  const drag = (event: PointerEvent) => {
    if (!held.current) return;
    at.current = held.current.from + held.current.x - event.clientX;
    draw();
  };
  const keys = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowLeft' ? -80 : event.key === 'ArrowRight' ? 80 : 0;
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    setDrifting(false);
    at.current += step;
    draw();
  };
  return (
    <>
      <div ref={frame} className="pano" role="group" aria-label={`${label}. Left and right arrows look around.`} tabIndex={0} data-ready={ready}
        onPointerDown={grab} onPointerMove={drag} onPointerUp={() => { held.current = null; }} onPointerCancel={() => { held.current = null; }} onKeyDown={keys}>
        <div ref={strip}>
          {/* Twice, so the end runs on into the beginning. */}
          <img src={photoUrl(src)} crossOrigin="anonymous" alt={label} draggable={false} onLoad={() => setReady(true)} />
          <img src={photoUrl(src)} crossOrigin="anonymous" alt="" draggable={false} />
        </div>
      </div>
      <button type="button" className="cam-full" onClick={() => setDrifting(!drifting)}>{drifting ? 'Hold still' : 'Look around'}</button>
    </>
  );
}
