import { useMemo, useState } from 'react';
import { photoUrl, type Camera } from '@nanoos/shared';
import { LAND, MAP, place } from './coastline';
import { spread, STATES } from './hops';

interface Props {
  cameras: Camera[];
  here: Camera;
  /** The camera we came from: a line flies from there. */
  from: Camera | null;
  live: (id: string) => boolean;
  onChoose: (id: string) => void;
}

/** The whole coast with every camera on it. Pointing at one shows what it saw last. */
export function CoastMap({ cameras, here, from, live, onChoose }: Props) {
  const marks = useMemo(() => spread(cameras.map((camera) => ({ camera, ...place(camera) })), 17), [cameras]);
  const [pointed, point] = useState<string | null>(null);
  const spot = (id: string) => marks.find((mark) => mark.camera.id === id);
  const [a, b] = [from && spot(from.id), spot(here.id)];
  const peek = pointed && pointed !== here.id ? spot(pointed) : undefined;
  // The flight bends out to sea, more so the longer it is.
  const bend = a && b ? Math.hypot(b.x - a.x, b.y - a.y) * 0.35 + 8 : 0;
  const flight = a && b && from!.id !== here.id ? `M${a.x} ${a.y}Q${Math.max(Math.min(a.x, b.x) - bend, 6)} ${(a.y + b.y) / 2} ${b.x} ${b.y}` : null;
  return (
    <div className="hop-map" style={{ aspectRatio: `${MAP.width} / ${MAP.height}` }} onPointerLeave={() => point(null)}>
      <svg viewBox={`0 0 ${MAP.width} ${MAP.height}`} aria-hidden="true">
        <path className="hop-land" d={LAND} />
        {flight && (
          <g key={flight}>
            <path className="hop-flight" d={flight} pathLength={1} />
            <circle className="hop-flyer" r={5} style={{ offsetPath: `path('${flight}')` }} />
          </g>
        )}
      </svg>
      {marks.map(({ camera, x, y }) => (
        <button key={camera.id} type="button" className="hop-mark" data-kind={camera.kind} data-live={live(camera.id)} aria-pressed={camera.id === here.id}
          aria-label={`${camera.name}, ${camera.kind === 'buoy' ? 'buoy' : 'beach'} camera, ${STATES[camera.state] ?? camera.state}`}
          style={{ left: `${(x / MAP.width) * 100}%`, top: `${(y / MAP.height) * 100}%` }}
          onClick={() => onChoose(camera.id)} onPointerEnter={(event) => event.pointerType === 'mouse' && point(camera.id)}
          onFocus={(event) => event.currentTarget.matches(':focus-visible') && point(camera.id)} onBlur={() => point(null)} />
      ))}
      {peek && (
        <div className="hop-peek" aria-hidden="true" data-below={peek.y < MAP.height * 0.3} data-left={peek.x > MAP.width / 2}
          style={{ left: `${(peek.x / MAP.width) * 100}%`, top: `${(peek.y / MAP.height) * 100}%` }}>
          {peek.camera.photo && <img src={photoUrl(peek.camera.photo.small)} crossOrigin="anonymous" alt="" />}
          <b>{peek.camera.name}</b>
        </div>
      )}
      <ul className="hop-key">
        <li data-kind="beach">Beach</li>
        <li data-kind="buoy">Buoy at sea</li>
      </ul>
    </div>
  );
}
