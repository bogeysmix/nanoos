import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { scaleLinear } from 'd3';
import { hour, monthTicks } from './format';

const H = 150;
const M = { top: 8, right: 8, bottom: 24, left: 48 };

/** One list of numbers over time. Years of hours are drawn as the lowest and highest in each pixel, so no peak is lost. */
export function SeriesChart({ name, values, start, step }: { name: string; values: (number | null)[]; start: number; step: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const watch = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);

  let low = Infinity;
  let high = -Infinity;
  for (const v of values) if (v !== null) { low = Math.min(low, v); high = Math.max(high, v); }
  const last = values.length - 1;
  const inner = Math.max(width - M.left - M.right, 1);
  const x = (i: number) => M.left + (i / Math.max(last, 1)) * inner;
  const y = scaleLinear().domain([low, high]).nice(4).range([H - M.bottom, M.top]);
  const inside = (i: number) => Math.min(Math.max(i, 0), last);

  const line = () => {
    const per = Math.max(1, Math.ceil(values.length / inner));
    let d = '';
    let drawing = false;
    for (let i = 0; i < values.length; i += per) {
      const some = values.slice(i, i + per).filter((v) => v !== null);
      if (some.length) {
        const px = x(i).toFixed(1);
        d += `${drawing ? 'L' : 'M'}${px} ${y(Math.min(...some)).toFixed(1)}${per > 1 ? `L${px} ${y(Math.max(...some)).toFixed(1)}` : 'h0'}`;
      }
      drawing = some.length > 0;
    }
    return d;
  };
  const point = (e: PointerEvent<SVGSVGElement>) => setAt(inside(Math.round(((e.clientX - e.currentTarget.getBoundingClientRect().left - M.left) / inner) * last)));
  const keys = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1, PageDown: -24, PageUp: 24 }[e.key];
    if (!by) return;
    e.preventDefault();
    setAt((now) => inside((now ?? last) + by));
  };
  const value = at === null ? null : values[at] ?? null;

  return (
    <figure className="series" ref={box}>
      <figcaption>
        <strong>{name}</strong>
        <span className="muted">{at === null ? 'Point at the line to read a value' : <>{hour(start + at * step)}: <b>{value ?? 'no reading'}</b></>}</span>
      </figcaption>
      {high < low ? <p className="muted">Every value in this list is empty.</p> : width > 0 && (
        <svg width={width} height={H} role="img" aria-label={`${name}, from ${hour(start)} to ${hour(start + last * step)}`} tabIndex={0}
          onPointerMove={point} onPointerDown={point} onPointerLeave={() => setAt(null)} onKeyDown={keys} onBlur={() => setAt(null)}>
          {y.ticks(4).map((tick) => <g key={tick}><path className="series-grid" d={`M${M.left} ${y(tick)}H${width - M.right}`} /><text x={M.left - 8} y={y(tick)} dy="0.32em" textAnchor="end">{tick}</text></g>)}
          {monthTicks(start, start + last * step, width / 80).map((tick) => {
            const px = x((tick.at - start) / step);
            return px > width - 24 ? null : <text key={tick.at} x={px} y={H - 6} textAnchor="middle">{tick.text}</text>;
          })}
          <path className="series-line" d={line()} />
          {at !== null && <path className="series-cross" d={`M${x(at)} ${M.top}V${H - M.bottom}`} />}
          {at !== null && value !== null && <circle className="series-dot" cx={x(at)} cy={y(value)} r="5" />}
        </svg>
      )}
    </figure>
  );
}
