import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useWidth } from './useWidth';

export interface Bar { /** From zero up, or down when negative. Drawn on each other. */ parts: { value: number; color: string }[]; title: string; lines: string[]; /** A line across the bar, for what is usual. */ mark?: number }
interface Props {
  label: string;
  bars: Bar[];
  /** Names under some of the bars. */
  ticks: { at: number; text: string }[];
  yTicks: number[];
  formatTick: (value: number) => string;
  legend?: { name: string; color: string; line?: boolean }[];
  /** Makes the scale reach this far. */
  include?: number[];
  onPick?: (index: number) => void;
  height?: number;
}
const M = { top: 12, right: 8, bottom: 28, left: 52 };

/** Bars side by side, with a reading of the one pointed at. */
export function BarChart({ label, bars, ticks, yTicks, formatTick, legend, include = [], onPick, height = 240 }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
  const totals = bars.map((b) => b.parts.reduce((sum, p) => sum + p.value, 0));
  const reach = [...totals, ...bars.flatMap((b) => b.mark ?? []), ...include];
  const [low, high] = [Math.min(0, ...reach), Math.max(0, ...reach)];
  const pad = (high - low) * 0.05 || 1;
  const [bottom, top] = [low < 0 ? low - pad : 0, high + pad];
  const y = (v: number) => M.top + ((top - v) / (top - bottom)) * (height - M.top - M.bottom);
  const slot = (width - M.left - M.right) / Math.max(bars.length, 1);
  const wide = Math.max(slot - (slot > 5 ? Math.min(slot * 0.25, 3) : 0), 0.5);
  const x = (i: number) => M.left + i * slot;
  const inside = (i: number) => Math.min(Math.max(i, 0), bars.length - 1);
  const under = (e: { clientX: number; currentTarget: Element }) => inside(Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left - M.left) / slot));
  const keys = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1, PageDown: -12, PageUp: 12 }[e.key];
    if (e.key === 'Enter' && at !== null) onPick?.(at);
    if (!by) return;
    e.preventDefault();
    setAt((now) => inside((now ?? bars.length - 1) + by));
  };
  // On a phone, names that would touch the one before are left out.
  let used = -Infinity;
  const named = ticks.flatMap((t) => {
    const half = t.text.length * 4;
    const middle = Math.min(x(t.at) + slot / 2, width - half);
    if (middle - half < used + 6) return [];
    used = middle + half;
    return [{ ...t, middle }];
  });
  // The same up the side, counted from zero.
  const inView = yTicks.filter((t) => t >= bottom && t <= top);
  const apart = (side: number[]) => side.reduce<number[]>((kept, t) => (Math.abs(y(t) - y(kept.at(-1) ?? 0)) < 14 ? kept : [...kept, t]), []);
  const levels = [...apart(inView.filter((t) => t < 0).sort((a, b) => b - a)), ...inView.filter((t) => t === 0), ...apart(inView.filter((t) => t > 0).sort((a, b) => a - b))];
  const read = at === null ? undefined : bars[at];

  return (
    <div className="chart" ref={ref}>
      {legend && <ul className="chart-key">{legend.map((l) => <li key={l.name}><svg width="12" height="12" aria-hidden="true">{l.line ? <rect y="5" width="12" height="3" fill={l.color} /> : <rect width="12" height="12" rx="2" fill={l.color} />}</svg>{l.name}</li>)}</ul>}
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={label} tabIndex={0} style={onPick && { cursor: 'pointer' }} onKeyDown={keys} onBlur={() => setAt(null)}
          onPointerMove={(e: PointerEvent<SVGSVGElement>) => setAt(under(e))} onPointerLeave={() => setAt(null)} onClick={(e) => { setAt(under(e)); onPick?.(under(e)); }}>
          {levels.map((t) => (
            <g key={t}>
              <path d={`M${M.left} ${y(t)}H${width - M.right}`} className={t === 0 ? 'chart-zero' : 'chart-grid'} />
              <text x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end">{formatTick(t)}</text>
            </g>
          ))}
          {at !== null && <rect className="chart-shade" x={x(at)} y={M.top} width={Math.max(slot, 2)} height={height - M.top - M.bottom} />}
          {bars.map((bar, i) => {
            let from = 0;
            return bar.parts.map((p, k) => {
              if (!p.value) return null;
              const start = from;
              from += p.value;
              return <rect key={`${i}-${k}`} x={x(i) + (slot - wide) / 2} y={y(Math.max(start, from))} width={wide} height={Math.abs(y(start) - y(from))} fill={p.color} />;
            });
          })}
          {bars.map((bar, i) => bar.mark !== undefined && <rect key={`mark-${i}`} className="chart-usual" x={x(i) + (slot - wide) / 2 - 1} y={y(bar.mark) - 1.5} width={wide + 2} height={3} />)}
          {named.map((t) => <text key={t.at} x={t.middle} y={height - 8} textAnchor="middle">{t.text}</text>)}
        </svg>
      )}
      {read && at !== null && (
        <div className="tip" style={x(at) > width / 2 ? { right: width - x(at) + 12 } : { left: x(at) + slot + 12 }}>
          <span>{read.title}</span>
          {read.lines.map((line) => <p key={line}>{line}</p>)}
        </div>
      )}
    </div>
  );
}
