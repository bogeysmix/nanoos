import { useEffect, useRef, useState } from 'react';
import type { MapLayer } from '@nanoos/shared';
import { Player, useSpeed } from '../Player';
import { hour, monthAndYear, shortDay, weekday } from '../units';

const noon = (date: string) => `${date}T20:00:00Z`;

/** The slider of a layer that has its own days: every month since 1981, or a forecast. */
export function LayerTime({ layer, date, onDate }: { layer: MapLayer; date: string; onDate: (date: string) => void }) {
  const [playing, setPlaying] = useState(false);
  const speed = useSpeed();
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
    // Slowly, no month is skipped.
    const usual = Math.ceil(dates.length / 180) * speed;
    const by = monthly ? Math.max(Math.round(usual), 1) : 1;
    const timer = setInterval(() => {
      if (now.current.at >= last) setPlaying(false);
      else now.current.onDate(dates[Math.min(now.current.at + by, last)]!);
    }, monthly ? (330 * by) / usual : 900 / speed);
    return () => clearInterval(timer);
  }, [playing, dates, last, monthly, speed]);

  return (
    <div className="layer-time">
      <Player label={monthly ? 'Play months' : 'Play forecast'} playing={playing} onToggle={() => {
        if (!playing && at >= last) onDate(dates[0]!);
        setPlaying(!playing);
      }} />
      <label>
        <b>{said}</b>
        <input type="range" min={0} max={last} value={at} aria-label={monthly ? 'Month of the map' : 'Day of the forecast'} aria-valuetext={said}
          onChange={(e) => { setPlaying(false); onDate(dates[Number(e.target.value)]!); }} />
        <span><span>{monthly ? monthAndYear(noon(dates[0]!)) : shortDay(noon(dates[0]!))}</span>{layer.issuedAt && <span>Issued {hour(layer.issuedAt)}</span>}<span>{monthly ? monthAndYear(noon(dates[last]!)) : shortDay(noon(dates[last]!))}</span></span>
      </label>
    </div>
  );
}
