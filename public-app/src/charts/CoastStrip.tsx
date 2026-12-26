import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { TideGauge } from '@nanoos/shared';
import { daily, timeAt } from '../analysis';
import { levelColor } from '../colors';
import { dateMarks, day, hour, useUnits } from '../units';
import { useWidth } from './useWidth';

interface Props { gauges: TideGauge[]; hourIndex: number; /** The newest value to show. */ last: number; onHour: (index: number) => void; /** The period, in words. */ when: string; /** It ends now. */ live: boolean; selected: string; onSelect: (gauge: string) => void }

const ROW = 24;
const GAP = 2;

/** The period for the whole coast at once: a row for each gauge, north at the top. It is also the time slider. */
export function CoastStrip({ gauges, hourIndex, last, onHour, when, live, selected, onSelect }: Props) {
  const units = useUnits();
  const [ref, width] = useWidth<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false);
  const rows = [...gauges].reverse(); // the API lists them south to north
  const hours = gauges[0]?.anomaly.length ?? 0;
  const byDay = !!gauges[0] && daily(gauges[0]);
  const [start, now, end] = [0, hourIndex, hours - 1].map((i) => (gauges[0] ? timeAt(gauges[0], i) : 0)) as [number, number, number];
  const said = byDay ? day(now) : `${hour(now)} Pacific`;

  useEffect(() => {
    const pen = canvas.current?.getContext('2d');
    if (!pen) return;
    const image = pen.createImageData(hours, rows.length);
    rows.forEach((gauge, r) => gauge.anomaly.forEach((value, i) => {
      if (value !== null) image.data.set([...levelColor(value), 255], (r * hours + i) * 4);
    }));
    pen.putImageData(image, 0, 0);
  }, [gauges]);

  // Playing: a month hour by hour in about twenty seconds, anything longer in about 120 pictures, so its maps can keep up.
  const long = byDay || hours > 24 * 45;
  const position = useRef(hourIndex);
  position.current = hourIndex;
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      if (position.current >= last) setPlaying(false);
      else onHour(Math.min(position.current + (long ? Math.ceil(hours / 120) : 3), last));
    }, long ? 230 : 80);
    return () => clearInterval(timer);
  }, [playing, last, onHour, long, hours]);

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
  const ticks = dateMarks(start, end, Math.max(width / 90, 2)).map((m) => ({ ...m, left: (m.at - start) / (end - start || 1) })).filter((m) => m.left > 0.03 && m.left < 0.97);

  return (
    <div className="strip">
      <div className="strip-controls">
        <button type="button" className="play" onClick={() => {
          if (!playing && hourIndex >= last) onHour(0);
          setPlaying(!playing);
        }}>
          <svg viewBox="0 0 16 16" aria-hidden="true">{playing ? <path d="M3 2h4v12H3zM9 2h4v12H9z" /> : <path d="M3 1.5v13l11-6.5z" />}</svg>
          {playing ? 'Pause' : 'Play'}
        </button>
        <p aria-live="off"><b>{said}</b>{byDay ? ', the average of the day' : live && hourIndex >= last && ', the newest hour'}</p>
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
            <canvas ref={canvas} style={hours > width ? { imageRendering: 'auto' } : undefined} width={hours} height={rows.length} aria-hidden="true" />
            <i className="strip-now" style={{ left }} />
          </div>
          <input type="range" min={0} max={hours - 1} value={hourIndex} aria-label={`Time, ${when}`} aria-valuetext={said}
            onChange={(e) => { setPlaying(false); onHour(Math.min(Number(e.target.value), last)); }} />
          <div className="strip-dates" aria-hidden="true">
            {ticks.map((t) => <span key={t.at} style={{ left: `${t.left * 100}%` }}>{t.text}</span>)}
          </div>
        </div>
      </div>
    </div>
  );
}
