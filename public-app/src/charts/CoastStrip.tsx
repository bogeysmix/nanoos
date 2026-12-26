import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { TideGauge } from '@nanoos/shared';
import { DAY, HOUR } from '../analysis';
import { levelColor } from '../colors';
import { day, hour, useUnits } from '../units';
import { useWidth } from './useWidth';

interface Props { gauges: TideGauge[]; hourIndex: number; /** The newest hour with readings. */ last: number; onHour: (hour: number) => void; selected: string; onSelect: (gauge: string) => void }

const ROW = 24;
const GAP = 2;

/** Thirty days of the whole coast at once: a row for each gauge, north at the top. It is also the time slider. */
export function CoastStrip({ gauges, hourIndex, last, onHour, selected, onSelect }: Props) {
  const units = useUnits();
  const [ref, width] = useWidth<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false);
  const rows = [...gauges].reverse(); // the API lists them south to north
  const hours = gauges[0]?.anomaly.length ?? 0;
  const start = gauges[0] ? Date.parse(gauges[0].startAt) : 0;
  const now = start + hourIndex * HOUR;

  useEffect(() => {
    const pen = canvas.current?.getContext('2d');
    if (!pen) return;
    const image = pen.createImageData(hours, rows.length);
    rows.forEach((gauge, r) => gauge.anomaly.forEach((value, i) => {
      if (value !== null) image.data.set([...levelColor(value), 255], (r * hours + i) * 4);
    }));
    pen.putImageData(image, 0, 0);
  }, [gauges]);

  // Playing: the month in about twenty seconds.
  const position = useRef(hourIndex);
  position.current = hourIndex;
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      if (position.current >= last) setPlaying(false);
      else onHour(Math.min(position.current + 3, last));
    }, 80);
    return () => clearInterval(timer);
  }, [playing, last, onHour]);

  const pick = (e: PointerEvent<HTMLDivElement>) => {
    if (e.type === 'pointermove' && !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const box = e.currentTarget.getBoundingClientRect();
    setPlaying(false);
    onHour(Math.min(Math.max(Math.round(((e.clientX - box.left) / box.width) * (hours - 1)), 0), last));
    if (e.type === 'pointerdown') {
      e.currentTarget.setPointerCapture(e.pointerId);
      const gauge = rows[Math.floor(((e.clientY - box.top) / box.height) * rows.length)];
      if (gauge) onSelect(gauge.id);
    }
  };
  const left = `${(hourIndex / Math.max(hours - 1, 1)) * 100}%`;
  const every = width < 500 ? 7 : 3;
  const ticks = Array.from({ length: Math.ceil(30 / every) }, (_, i) => (hours - 1 - (i + 0.5) * every * 24) / (hours - 1)).filter((t) => t > 0.03);

  return (
    <div className="strip">
      <div className="strip-controls">
        <button type="button" className="play" onClick={() => {
          if (!playing && hourIndex >= last) onHour(0);
          setPlaying(!playing);
        }}>
          <svg viewBox="0 0 16 16" aria-hidden="true">{playing ? <path d="M3 2h4v12H3zM9 2h4v12H9z" /> : <path d="M3 1.5v13l11-6.5z" />}</svg>
          {playing ? 'Pause' : 'Play 30 days'}
        </button>
        <p aria-live="off"><b>{hour(now)}</b> Pacific{hourIndex >= last && ', the newest hour'}</p>
      </div>
      <div className="strip-grid" style={{ '--rows': rows.length, '--row': `${ROW}px`, '--gap': `${GAP}px` } as React.CSSProperties}>
        <div className="strip-names">
          {rows.map((g) => (
            <button key={g.id} type="button" aria-pressed={g.id === selected} onClick={() => onSelect(g.id)}>
              <span>{g.name}</span> <b>{g.anomaly[hourIndex] == null ? '–' : units.formatDifference(g.anomaly[hourIndex]!)}</b>
            </button>
          ))}
        </div>
        <div className="strip-plot" ref={ref}>
          <div className="strip-cells" onPointerDown={pick} onPointerMove={pick}>
            <canvas ref={canvas} width={hours} height={rows.length} aria-hidden="true" />
            <i className="strip-now" style={{ left }} />
          </div>
          <input type="range" min={0} max={hours - 1} value={hourIndex} aria-label="Time, over the past 30 days" aria-valuetext={`${hour(now)} Pacific`}
            onChange={(e) => { setPlaying(false); onHour(Math.min(Number(e.target.value), last)); }} />
          <div className="strip-dates" aria-hidden="true">
            {ticks.map((t) => <span key={t} style={{ left: `${t * 100}%` }}>{day(start + Math.round((t * 29.96 * DAY) / HOUR) * HOUR)}</span>)}
          </div>
        </div>
      </div>
    </div>
  );
}
