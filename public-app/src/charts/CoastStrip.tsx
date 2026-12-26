import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { daily, timeAt, type Listed } from '../analysis';
import { dateMarks, day, hour } from '../units';
import { Player, useSpeed } from '../Player';
import { useWidth } from './useWidth';

/** One place, with a value for each step of the clock. */
export interface Row { id: string; name: string; values: (number | null)[] }
interface Props { /** From north to south. */ rows: Row[]; /** When the values are. */ clock: Listed; color: (value: number) => [number, number, number]; format: (value: number) => string; hourIndex: number; /** The newest value to show. */ last: number; onHour: (index: number) => void; /** The period, in words. */ when: string; /** It ends now. */ live: boolean; selected: string; onSelect: (id: string) => void }

const ROW = 24;
const GAP = 2;

/** The period for the whole coast at once: a row for each place, north at the top. It is also the time slider. */
export function CoastStrip({ rows, clock, color, format, hourIndex, last, onHour, when, live, selected, onSelect }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false);
  const hours = rows[0]?.values.length ?? 0;
  const byDay = daily(clock);
  const [start, now, end] = [0, hourIndex, hours - 1].map((i) => timeAt(clock, i)) as [number, number, number];
  const said = byDay ? day(now) : `${hour(now)} Pacific`;

  useEffect(() => {
    const pen = canvas.current?.getContext('2d');
    if (!pen) return;
    const image = pen.createImageData(hours, rows.length);
    rows.forEach((row, r) => row.values.forEach((value, i) => {
      if (value !== null) image.data.set([...color(value), 255], (r * hours + i) * 4);
    }));
    pen.putImageData(image, 0, 0);
  }, [rows, color]);

  // Playing: a month hour by hour in about twenty seconds, anything longer in about 120 pictures, so its maps can keep up.
  // Faster takes longer steps and not quicker ones, for the same reason. Slower takes shorter ones, so that it doesn't stutter.
  const speed = useSpeed();
  const long = byDay || hours > 24 * 45;
  const position = useRef(hourIndex);
  position.current = hourIndex;
  useEffect(() => {
    if (!playing) return;
    const every = long ? 230 / Math.max(Math.min(speed, 1), 0.5) : 80;
    const step = speed * (long ? hours / 120 / 230 : 3 / 80);
    // By the clock, so that a phone that draws slowly still plays at the speed that was chosen.
    let [before, due] = [performance.now(), 0];
    const timer = setInterval(() => {
      const now = performance.now();
      due += Math.min(now - before, 500) * step;
      before = now;
      if (position.current >= last) setPlaying(false);
      else if (due >= 1) {
        onHour(Math.min(position.current + Math.floor(due), last));
        due %= 1;
      }
    }, every);
    return () => clearInterval(timer);
  }, [playing, last, onHour, long, hours, speed]);

  const pick = (e: PointerEvent<HTMLDivElement>) => {
    if (e.type === 'pointermove' && !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const box = e.currentTarget.getBoundingClientRect();
    setPlaying(false);
    onHour(Math.min(Math.max(Math.round(((e.clientX - box.left) / box.width) * (hours - 1)), 0), last));
    if (e.type === 'pointerdown') {
      e.currentTarget.setPointerCapture(e.pointerId);
      const row = rows[Math.floor(((e.clientY - box.top) / box.height) * rows.length)];
      if (row) onSelect(row.id);
    }
  };
  const first = Math.min(...rows.map((r) => r.values.findIndex((v) => v !== null)).filter((i) => i >= 0));
  const left = `${(hourIndex / Math.max(hours - 1, 1)) * 100}%`;
  const ticks = dateMarks(start, end, Math.max(width / 65, 2)).map((m) => ({ ...m, left: (m.at - start) / (end - start || 1) })).filter((m) => m.left > 0.03 && m.left < 0.97);

  return (
    <div className="strip">
      <div className="strip-controls">
        <Player playing={playing} onToggle={() => {
          if (!playing && hourIndex >= last) onHour(0);
          setPlaying(!playing);
        }} />
        <p aria-live="off"><b>{said}</b>{byDay ? ', the average of the day' : live && hourIndex >= last && ', the newest hour'}</p>
      </div>
      <div className="strip-grid" style={{ '--rows': rows.length, '--row': `${ROW}px`, '--gap': `${GAP}px` } as React.CSSProperties}>
        <div className="strip-names">
          {rows.map((r) => (
            <button key={r.id} type="button" aria-pressed={r.id === selected} onClick={() => onSelect(r.id)}>
              <span>{r.name}</span> <b>{r.values[hourIndex] == null ? '–' : format(r.values[hourIndex]!)}</b>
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
          {first > hours / 10 && first < hours && <p className="strip-note">These readings begin on {day(timeAt(clock, first))}.</p>}
        </div>
      </div>
    </div>
  );
}
