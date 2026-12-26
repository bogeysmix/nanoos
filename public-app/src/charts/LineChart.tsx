import { useId, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useWidth } from './useWidth';

export interface Line { name: string; color: string; values: (number | null)[]; dashed?: boolean }
interface Props {
  label: string;
  lines: Line[];
  /** The time of each value, evenly spaced. */
  start: number;
  step: number;
  ticks: { at: number; text: string }[];
  yTicks: number[];
  /** Makes the scale include this value. */
  include?: number[];
  formatTick: (value: number) => string;
  formatValue: (value: number) => string;
  formatTime: (at: number) => string;
  /** Shade between the line and zero. Only for a single line. */
  fill?: boolean;
  marker?: number;
  shade?: { from: number; to: number; text: string };
  /** A stretch of time to point out. */
  chosen?: { from: number; to: number };
  height?: number;
}

const M = { top: 12, right: 12, bottom: 28, left: 52 };

/** A line chart over time with a crosshair. Gaps in the data stay gaps. */
export function LineChart({ label, lines, start, step, ticks, yTicks, include = [], formatTick, formatValue, formatTime, fill, marker, shade, chosen, height = 220 }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
  const clip = useId();
  const count = lines[0]?.values.length ?? 0;
  const all = [...lines.flatMap((l) => l.values.filter((v) => v !== null)), ...include];
  const [low, high] = [Math.min(...all), Math.max(...all)];
  const pad = (high - low) * 0.06 || 0.1;
  const x = (i: number) => M.left + (i / Math.max(count - 1, 1)) * (width - M.left - M.right);
  const xTime = (time: number) => x((time - start) / step);
  const y = (v: number) => M.top + ((high + pad - v) / (high - low + pad * 2)) * (height - M.top - M.bottom);
  const inside = (i: number) => Math.min(Math.max(i, 0), count - 1);

  const path = (values: (number | null)[]) =>
    values.reduce<string>((d, v, i) => (v === null ? d : `${d}${i && values[i - 1] !== null ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}h0`), ''); // h0 makes a dot of an hour that stands alone
  const area = (values: (number | null)[]) => {
    let d = '';
    let from = -1;
    values.forEach((v, i) => {
      if (v !== null && from < 0) from = i;
      if (from >= 0 && (v === null || i === values.length - 1)) {
        const to = v === null ? i - 1 : i;
        d += `M${x(from).toFixed(1)} ${y(0).toFixed(1)}${values.slice(from, to + 1).map((p, k) => `L${x(from + k).toFixed(1)} ${y(p!).toFixed(1)}`).join('')}L${x(to).toFixed(1)} ${y(0).toFixed(1)}Z`;
        from = -1;
      }
    });
    return d;
  };

  const point = (e: PointerEvent<SVGSVGElement>) =>
    setAt(inside(Math.round(((e.clientX - e.currentTarget.getBoundingClientRect().left - M.left) / (width - M.left - M.right)) * (count - 1))));
  const keys = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1, PageDown: -24, PageUp: 24 }[e.key];
    if (!by) return;
    e.preventDefault();
    setAt((now) => inside((now ?? count - 1) + by));
  };
  const read = at === null ? null : { x: x(at), time: formatTime(start + at * step), rows: lines.map((l) => ({ ...l, value: l.values[at] ?? null })) };

  return (
    <div className="chart" ref={ref}>
      {lines.length > 1 && (
        <ul className="chart-key">
          {lines.map((l) => <li key={l.name}><svg width="22" height="8" aria-hidden="true"><path d="M0 4H22" stroke={l.color} strokeWidth="2" strokeDasharray={l.dashed ? '5 3' : undefined} /></svg>{l.name}</li>)}
        </ul>
      )}
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={label} tabIndex={0} onKeyDown={keys} onBlur={() => setAt(null)}
          onPointerMove={point} onPointerDown={point} onPointerLeave={() => setAt(null)}>
          <defs><clipPath id={clip}><rect x={M.left} y={0} width={Math.max(width - M.left - M.right, 0)} height={height - M.bottom + 2} /></clipPath></defs>
          {chosen && <rect className="chart-chosen" x={Math.max(xTime(chosen.from), M.left)} y={M.top} width={Math.max(Math.min(xTime(chosen.to), width - M.right) - Math.max(xTime(chosen.from), M.left), 2)} height={height - M.top - M.bottom} />}
          {shade && (
            <g>
              <rect className="chart-shade" x={xTime(shade.from)} y={M.top} width={Math.max(xTime(shade.to) - xTime(shade.from), 0)} height={height - M.top - M.bottom} />
              <text className="chart-note" x={(xTime(shade.from) + xTime(shade.to)) / 2} y={M.top + 20} textAnchor="middle">{shade.text}</text>
            </g>
          )}
          {yTicks.filter((t) => t >= low - pad && t <= high + pad).map((t) => (
            <g key={t}>
              <path d={`M${M.left} ${y(t)}H${width - M.right}`} className={t === 0 ? 'chart-zero' : 'chart-grid'} />
              <text x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end">{formatTick(t)}</text>
            </g>
          ))}
          {ticks.map((t) => {
            const px = xTime(t.at);
            return px < M.left || px > width - M.right ? null : <text key={t.at} x={px} y={height - 8} textAnchor={px > width - 40 ? 'end' : 'middle'}>{t.text}</text>;
          })}
          <g clipPath={`url(#${clip})`}>
            {fill && lines[0] && <path d={area(lines[0].values)} fill={lines[0].color} opacity="0.12" />}
            {lines.map((l) => <path key={l.name} d={path(l.values)} fill="none" stroke={l.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={l.dashed ? '5 4' : undefined} />)}
          </g>
          {marker !== undefined && <path d={`M${xTime(marker)} ${M.top}V${height - M.bottom}`} className="chart-marker" />}
          {read && (
            <g pointerEvents="none">
              <path d={`M${read.x} ${M.top}V${height - M.bottom}`} className="chart-cross" />
              {read.rows.map((r) => r.value !== null && <circle key={r.name} cx={read.x} cy={y(r.value)} r="5" fill={r.color} className="chart-dot" />)}
            </g>
          )}
        </svg>
      )}
      {read && (
        <div className="tip" style={read.x > width / 2 ? { right: width - read.x + 12 } : { left: read.x + 12 }}>
          <span>{read.time}</span>
          {read.rows.map((r) => <p key={r.name}><i style={{ background: r.color }} /><b>{r.value === null ? 'No good reading' : formatValue(r.value)}</b> {lines.length > 1 && r.name}</p>)}
        </div>
      )}
    </div>
  );
}
