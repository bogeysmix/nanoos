import { useEffect, useRef, useState } from 'react';
import type { MapLayer } from '@nanoos/shared';
import { hour, monthAndYear, shortDay, weekday } from '../units';

const noon = (date: string) => `${date}T20:00:00Z`;

/** The slider of a layer that has its own days: every month since 1981, or a forecast. */
export function LayerTime({ layer, date, onDate }: { layer: MapLayer; date: string; onDate: (date: string) => void }) {
  const [playing, setPlaying] = useState(false);
  const { dates } = layer;
  const monthly = layer.every === 'month';
  const at = Math.max(dates.indexOf(date), 0);
  const last = dates.length - 1;
  const said = monthly ? monthAndYear(noon(date)) : `${weekday(noon(date))}, ${shortDay(noon(date))}`;
  const now = useRef({ at, onDate });
  now.current = { at, onDate };
  useEffect(() => {
    if (!playing) return;
    // Decades in about a minute, so that the maps can keep up. A forecast has a map a day, and each is worth a look.
    const by = Math.ceil(dates.length / 180);
    const timer = setInterval(() => {
      if (now.current.at >= last) setPlaying(false);
      else now.current.onDate(dates[Math.min(now.current.at + by, last)]!);
    }, monthly ? 330 : 900);
    return () => clearInterval(timer);
  }, [playing, dates, last, monthly]);

  return (
    <div className="layer-time">
      <button type="button" className="play" onClick={() => {
        if (!playing && at >= last) onDate(dates[0]!);
        setPlaying(!playing);
      }}>
        <svg viewBox="0 0 16 16" aria-hidden="true">{playing ? <path d="M3 2h4v12H3zM9 2h4v12H9z" /> : <path d="M3 1.5v13l11-6.5z" />}</svg>
        {playing ? 'Pause' : monthly ? 'Play months' : 'Play forecast'}
      </button>
      <label>
        <b>{said}</b>
        <input type="range" min={0} max={last} value={at} aria-label={monthly ? 'Month of the map' : 'Day of the forecast'} aria-valuetext={said}
          onChange={(e) => { setPlaying(false); onDate(dates[Number(e.target.value)]!); }} />
        <span><span>{monthly ? monthAndYear(noon(dates[0]!)) : shortDay(noon(dates[0]!))}</span>{layer.issuedAt && <span>Issued {hour(layer.issuedAt)}</span>}<span>{monthly ? monthAndYear(noon(dates[last]!)) : shortDay(noon(dates[last]!))}</span></span>
      </label>
    </div>
  );
}
