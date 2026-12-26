// The parts a dashboard is built from. handlers/analyst_brief.py describes them to the model, prop for prop: change one
// and change the other. They are forgiving on purpose: an empty list, a null or a time as text is drawn, not a crash.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import * as d3 from 'd3';
import {
  Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceArea, ReferenceDot, ReferenceLine, ResponsiveContainer, Scatter as Dots, ScatterChart, Tooltip, XAxis, YAxis, Area, ComposedChart,
} from 'recharts';
import type { FlintWish } from './flint';
import type { SeaWish } from './coast3d';
import land from './coast.json';
import relief from './relief.webp?inline';

type Row = Record<string, unknown>;
type When = string | number | Date;

// ---------- Colors: made for the dark ground, and checked on it for color blindness. Always used in this order ----------
export const colors = {
  series: ['#2f9fe8', '#e8772e', '#12b48c', '#c2941a', '#e46cae', '#5fa83a', '#8f78f0', '#ec5a5a'],
  above: '#f0596b',
  below: '#4fb3e8',
  ink: '#eef6fb',
  soft: '#a9c3d3',
  line: '#1b4160',
  axis: '#3d6684',
  rest: '#7d95a5',
  panel: '#0a2740',
  ground: '#06182a',
};
const RAMPS: Record<string, string[]> = {
  // "thermal" is the ocean science one (cmocean). The others go from the ground's own navy to light, and the last goes
  // two ways from it, as on the public page: what is unusual glows.
  thermal: ['#0d3a5c', '#2c3395', '#744992', '#b15f82', '#eb7958', '#fbb43d', '#e8fa5b'],
  sequential: ['#123f63', '#1c6796', '#2f9fd0', '#7ed0ec', '#e2f7ff'],
  diverging: ['#d3f1ff', '#79c8f0', '#2c86bb', '#1d4763', '#b13a57', '#f5707c', '#ffd3cc'],
};

// ---------- Numbers and times. Every time is UTC, like the data ----------
const missing = '–';
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const ms = (time: unknown) => (isNumber(time) ? time : time instanceof Date ? time.getTime() : Date.parse(String(time)));
const written = (time: unknown, options: Intl.DateTimeFormatOptions) =>
  time == null || Number.isNaN(ms(time)) ? missing : new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...options }).format(ms(time));
export const fmt = {
  number: (value: unknown, digits?: number) => (isNumber(value)
    ? value.toLocaleString('en-US', { minimumFractionDigits: digits ?? 0, maximumFractionDigits: digits ?? 2 }).replace(/^-/, '−') : missing),
  date: (time?: When | null) => written(time, { month: 'short', day: 'numeric', year: 'numeric' }),
  dateTime: (time?: When | null) => {
    const text = written(time, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    return text === missing ? text : `${text} UTC`;
  },
  ago: (time?: When | null) => {
    const minutes = (Date.now() - ms(time)) / 60000;
    if (time == null || Number.isNaN(minutes)) return missing;
    const [count, unit] = minutes < 90 ? [minutes, 'minute'] : minutes < 2880 ? [minutes / 60, 'hour'] : [minutes / 1440, 'day'];
    const whole = Math.max(0, Math.round(count));
    return `${whole} ${unit}${whole === 1 ? '' : 's'} ago`;
  },
};
const withUnit = (value: unknown, unit?: string, digits?: number) => `${fmt.number(value, digits)}${unit && isNumber(value) ? ` ${unit}` : ''}`;

/** Long rows to one row per `index`, with a column for each different `column`. */
export function pivot(rows: Row[] = [], index: string, column: string, value: string): Row[] {
  const found = new Map<unknown, Row>();
  for (const row of rows) {
    if (!found.has(row[index])) found.set(row[index], { [index]: row[index] });
    found.get(row[index])![String(row[column])] = row[value];
  }
  return [...found.values()];
}

// ---------- Layout ----------
export function Page({ title, subtitle, controls, hero, children }: { title?: ReactNode; subtitle?: ReactNode; controls?: ReactNode; hero?: ReactNode; children?: ReactNode }) {
  return (
    <main className={hero ? 'page with-hero' : 'page'}>
      <header className="page-head">
        <img src={relief} alt="" aria-hidden="true" />
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </header>
      {controls && <div className="controls">{controls}</div>}
      {hero && <div className="hero">{hero}</div>}
      {children}
    </main>
  );
}

export const Grid = ({ min = 320, children }: { min?: number; children?: ReactNode }) => (
  <div className="grid" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${min}px), 1fr))` }}>{children}</div>
);

export function Panel({ title, subtitle, source, wide, children }: { title?: ReactNode; subtitle?: ReactNode; source?: ReactNode; wide?: boolean; children?: ReactNode }) {
  return (
    <section className={`panel${wide ? ' wide' : ''}`}>
      {(title || subtitle) && <header className="panel-head">{title && <h2>{title}</h2>}{subtitle && <p>{subtitle}</p>}</header>}
      {children}
      {source && <p className="source">Data: {source}</p>}
    </section>
  );
}

export function Stat({ label, value, unit, note, trend }: { label?: ReactNode; value?: ReactNode; unit?: ReactNode; note?: ReactNode; trend?: (number | null)[] }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{isNumber(value) ? fmt.number(value) : value ?? missing}{unit && <small>{unit}</small>}</div>
      {note && <div className="stat-note">{note}</div>}
      {trend && trend.filter(isNumber).length > 1 && <Spark values={trend} />}
    </div>
  );
}

function Spark({ values }: { values: (number | null)[] }) {
  const fade = useId();
  const [low, high] = d3.extent(values.filter(isNumber)) as [number, number];
  const x = d3.scaleLinear([0, values.length - 1], [0, 236]);
  const y = d3.scaleLinear([low, high === low ? low + 1 : high], [40, 6]);
  const line = d3.line<number | null>().defined(isNumber).x((_, i) => x(i)).y((v) => y(v!));
  const under = d3.area<number | null>().defined(isNumber).x((_, i) => x(i)).y0(48).y1((v) => y(v!));
  const last = values.findLastIndex(isNumber);
  return (
    <svg viewBox="0 0 244 48" aria-hidden="true">
      <Fade id={fade} color={colors.series[0]} from={0.45} />
      <path d={under(values) ?? ''} fill={`url(#${fade})`} />
      <path d={line(values) ?? ''} fill="none" stroke={colors.series[0]} strokeWidth="2" style={glow(colors.series[0])} />
      <circle cx={x(last)} cy={y(values[last]!)} r="3.5" fill="#fff" style={glow('#ffffff')} />
    </svg>
  );
}

const glow = (color: string): CSSProperties => ({ filter: `drop-shadow(0 0 5px ${color}99)` });
/** From the line's color at the top to nothing at the bottom. */
const Fade = ({ id, color, from = 0.35 }: { id: string; color: string; from?: number }) => (
  <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity={from} /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
);

export const Note = ({ children }: { children?: ReactNode }) => <p className="note">{children}</p>;
const Nothing = ({ height }: { height?: number }) => <div className="none" style={{ minHeight: height }}>No data for this yet.</div>;

// ---------- Controls ----------
type Option = string | number | { value: string | number; label: string };
interface Choice { label?: string; value: unknown; onChange?: (value: never) => void; options?: Option[] }
const listed = (options: Option[] = []) => options.map((option) => (typeof option === 'object' ? option : { value: option, label: String(option) }));

export function Select({ label, value, onChange, options }: Choice) {
  const choices = listed(options);
  return (
    <label className="control">
      {label}
      <select value={String(value)} onChange={(e) => onChange?.(choices[e.target.selectedIndex].value as never)}>
        {choices.map((choice) => <option key={choice.value} value={String(choice.value)}>{choice.label}</option>)}
      </select>
    </label>
  );
}

export function Toggle({ label, value, onChange, options }: Choice) {
  return (
    <div className="control" role="group" aria-label={label}>
      {label}
      <div className="toggle">
        {listed(options).map((choice) => (
          <button key={choice.value} type="button" aria-pressed={choice.value === value} onClick={() => onChange?.(choice.value as never)}>{choice.label}</button>
        ))}
      </div>
    </div>
  );
}

// ---------- Shared by the charts ----------
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const watch = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    watch.observe(ref.current);
    return () => watch.disconnect();
  }, []);
  return [ref, width] as const;
}

function useCanvas(width: number, height: number, draw: (pen: CanvasRenderingContext2D) => void) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const pen = canvas?.getContext('2d');
    if (!canvas || !pen || width <= 0) return;
    const dense = Math.min(devicePixelRatio || 1, 2);
    canvas.width = width * dense;
    canvas.height = height * dense;
    pen.setTransform(dense, 0, 0, dense, 0, 0);
    pen.clearRect(0, 0, width, height);
    draw(pen);
  });
  return <canvas ref={ref} style={{ width, height }} aria-hidden="true" />;
}

function useScale(values: number[], scale = 'sequential', domain?: [number, number]) {
  return useMemo(() => {
    const ramp = RAMPS[scale] ?? RAMPS.sequential;
    let [low, high] = domain ?? (d3.extent(values) as [number, number]);
    if (!domain && scale === 'diverging') [low, high] = [-1, 1].map((sign) => sign * Math.max(Math.abs(low), Math.abs(high))) as [number, number];
    if (!isNumber(low) || !isNumber(high)) [low, high] = [0, 1];
    if (low === high) high = low + 1;
    const paint = d3.scaleSequential(d3.interpolateRgbBasis(ramp)).domain([low, high]).clamp(true);
    return { paint, low, high, ramp };
  }, [values, scale, domain?.[0], domain?.[1]]);
}

const ScaleKey = ({ scale, unit }: { scale: ReturnType<typeof useScale>; unit?: string }) => (
  <div className="scale">
    <span>{fmt.number(scale.low)}</span>
    <i style={{ background: `linear-gradient(90deg, ${d3.range(0, 1.01, 0.1).map((t) => scale.paint(scale.low + t * (scale.high - scale.low))).join(', ')})` }} />
    <span>{fmt.number(scale.high)}</span>
    {unit && <span>{unit}</span>}
  </div>
);

const HALO = { stroke: colors.ground, strokeWidth: 3, paintOrder: 'stroke', strokeLinejoin: 'round' } as const; // behind text that crosses a mark
const AXIS = { stroke: colors.axis, tick: { fill: colors.soft, fontSize: 12 }, tickLine: false } as const;
const timeTick = (span: number) => d3.utcFormat(span > 300 * 864e5 ? '%b %Y' : span > 3 * 864e5 ? '%b %-d' : '%b %-d %H:%M');
/** Clean steps for a value axis that covers the data and whatever else must be seen. */
function valueAxis(values: number[]) {
  const [low, high] = d3.extent(values) as [number | undefined, number | undefined];
  const scale = d3.scaleLinear().domain([low ?? 0, high === low ? (high ?? 0) + 1 : high ?? 1]).nice(5);
  return { domain: scale.domain() as [number, number], ticks: scale.ticks(5) };
}

interface Series { key: string; label?: string; color?: string; dashed?: boolean }
/** Colors run out after eight, and are never used twice: the rest are gray, and the list under the pointer tells them apart. */
const styled = (series: (Series | string)[]) => series.map((s) => (typeof s === 'string' ? { key: s } as Series : s))
  .map((s, i) => ({ ...s, label: s.label ?? s.key, color: (i < colors.series.length && s.color) || colors.series[i] || colors.rest }));

type Timed = Row & { __at: number };
/** The rows with each line's points to draw in __0, __1... A line joins its own readings, and stops where it has none for
 * a while. Rows can be missing altogether and lines read at different times share rows, so a gap is judged by how often
 * that line usually reads. An empty row is put in each gap to end the line there. */
function withGaps(rows: Timed[], keys: string[]): Timed[] {
  const each = keys.map((key) => {
    const known = rows.filter((row) => isNumber(row[key]));
    const longest = 2.5 * (d3.median(d3.pairs(known), ([a, b]) => b.__at - a.__at) ?? 0);
    return { key, known, longest, gaps: d3.pairs(known).filter(([a, b]) => b.__at - a.__at > longest).map(([a, b]) => (a.__at + b.__at) / 2) };
  });
  const all: Timed[] = [...rows.map((row) => ({ ...row })), ...[...new Set(each.flatMap((line) => line.gaps))].map((__at) => ({ __at }))]
    .sort((a, b) => a.__at - b.__at);
  each.forEach(({ key, known, longest }, i) => {
    let next = 0; // the first known reading at or after this row
    for (const row of all) {
      while (next < known.length && known[next].__at < row.__at) next++;
      const [a, b] = [known[next - 1], known[next]];
      if (b?.__at === row.__at) row[`__${i}`] = b[key];
      else if (a && b && b.__at - a.__at <= longest) {
        const [u, v] = [a[key] as number, b[key] as number];
        row[`__${i}`] = u + ((v - u) * (row.__at - a.__at)) / (b.__at - a.__at);
      } else row[`__${i}`] = null;
    }
  });
  return all;
}

// ---------- Lines over time ----------
export function TimeSeries({ data = [], x = 'time', series = [], unit, height = 280, levels = [], marks = [], area }: {
  data?: Row[]; x?: string; series?: (Series | string)[]; unit?: string; height?: number;
  levels?: { y: number; label?: string }[]; marks?: { x: When; label?: string }[]; area?: boolean;
}) {
  const [zoom, setZoom] = useState<[number, number] | null>(null);
  const [drag, setDrag] = useState<[number, number] | null>(null);
  const fade = useId();
  const lines = styled(series);
  const keys = lines.map((line) => line.key).join('\n');
  const rows = useMemo(() => data.map((row) => ({ ...row, __at: ms(row[x]) })).filter((row) => !Number.isNaN(row.__at))
    .sort((a, b) => a.__at - b.__at) as Timed[], [data, x]);
  const shown = zoom ? rows.filter((row) => row.__at >= zoom[0] && row.__at <= zoom[1]) : rows;
  const plotted = useMemo(() => withGaps(rows, keys.split('\n')), [rows, keys]);
  if (!shown.length || !lines.length) return <Nothing height={height} />;

  const [first, last] = [shown[0].__at, shown[shown.length - 1].__at];
  const axis = valueAxis([...lines.flatMap((line) => shown.map((row) => row[line.key]).filter(isNumber)), ...levels.map((level) => level.y).filter(isNumber)]);
  const newest = lines.map((line) => ({ line, row: shown.findLast((row) => isNumber(row[line.key])) }));
  const at = (event: { activeLabel?: string | number }) => (event.activeLabel === undefined ? null : Number(event.activeLabel));
  const finish = () => {
    if (drag && Math.abs(drag[1] - drag[0]) > (last - first) / 50) setZoom([Math.min(...drag), Math.max(...drag)]);
    setDrag(null);
  };
  return (
    <div className="plot">
      {zoom && <button type="button" className="small reset" onClick={() => setZoom(null)}>Show all</button>}
      {lines.length > 1 && <Legend items={lines} />}
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={plotted.filter((row) => row.__at >= first && row.__at <= last)} margin={{ top: 14, right: 16, bottom: 0, left: 0 }}
          onMouseDown={(event) => { const t = at(event); if (t !== null) setDrag([t, t]); }}
          onMouseMove={(event) => { const t = at(event); if (t !== null && drag) setDrag([drag[0], t]); }}
          onMouseUp={finish} onMouseLeave={() => setDrag(null)}>
          <CartesianGrid vertical={false} stroke={colors.line} />
          <XAxis dataKey="__at" type="number" scale="time" domain={[first, last]} {...AXIS} minTickGap={36}
            ticks={d3.scaleUtc([first, last], [0, 1]).ticks(7).map(Number)} tickFormatter={(t) => timeTick(last - first)(new Date(t))} />
          <YAxis domain={axis.domain} ticks={axis.ticks} {...AXIS} axisLine={false} width={54} tickFormatter={(v) => fmt.number(v)}
            label={unit ? { value: unit, position: 'insideTopLeft', dx: 8, dy: -14, fill: colors.soft, fontSize: 12 } : undefined} />
          <Tooltip isAnimationActive={false} cursor={{ stroke: colors.soft }} content={({ active, payload, label }) => (active && payload?.length && lines.some((line) => isNumber((payload[0].payload as Row)[line.key])) ? (
            <div className="tip">
              <div className="tip-head">{fmt.dateTime(label as number)}</div>
              {lines.filter((line) => lines.length === 1 || isNumber((payload[0].payload as Row)[line.key]))
                .map((line) => <TipRow key={line.key} color={line.color} label={line.label} value={withUnit((payload[0].payload as Row)[line.key], unit)} />)}
            </div>
          ) : null)} />
          {lines.map((line, n) => <Fade key={line.key} id={`${fade}${n}`} color={line.color} />)}
          {(area ?? lines.length === 1) && lines.map((line, n) => <Area key={`a-${line.key}`} dataKey={`__${n}`} stroke="none" fill={`url(#${fade}${n})`} fillOpacity={1} baseValue="dataMin" isAnimationActive={false} activeDot={false} />)}
          {levels.map((level, n) => <ReferenceLine key={n} y={level.y} stroke={colors.soft} strokeWidth={1.5} strokeDasharray="6 4"
            label={{ value: level.label, position: 'insideBottomRight', fill: colors.soft, fontSize: 12, style: HALO }} />)}
          {marks.map((mark, n) => <ReferenceLine key={n} x={ms(mark.x)} stroke={colors.soft} label={{ value: mark.label, position: 'insideTopLeft', fill: colors.soft, fontSize: 12 }} />)}
          {lines.map((line, n) => <Line key={line.key} dataKey={`__${n}`} stroke={line.color} strokeWidth={2.25} strokeDasharray={line.dashed ? '6 4' : undefined} style={glow(line.color)}
            dot={false} activeDot={{ r: 4, stroke: '#fff', strokeWidth: 2 }} isAnimationActive={false} connectNulls={false} />)}
          {newest.map(({ line, row }) => row && <ReferenceDot key={line.key} x={row.__at} y={row[line.key] as number} r={4} fill="#fff" stroke={line.color} strokeWidth={2.5} style={glow(line.color)} />)}
          {drag && drag[0] !== drag[1] && <ReferenceArea x1={drag[0]} x2={drag[1]} fill={colors.series[0]} fillOpacity={0.12} />}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

const TipRow = ({ color, label, value }: { color?: string; label?: ReactNode; value: ReactNode }) => (
  <div className="tip-row">{color && <Key color={color} />}<b>{value}</b><span>{label}</span></div>
);
const Key = ({ color, dashed }: { color: string; dashed?: boolean }) => (
  <svg width="16" height="4" aria-hidden="true"><line x1="0" x2="16" y1="2" y2="2" stroke={color} strokeWidth="3" strokeDasharray={dashed ? '4 3' : undefined} /></svg>
);
const Legend = ({ items }: { items: { label?: string; color: string; dashed?: boolean }[] }) => (
  <div className="legend">{items.map((item, n) => <span key={n}><Key {...item} />{item.label}</span>)}</div>
);

// ---------- Down through the water: the value across, the depth down ----------
export function Profile({ data = [], y = 'depth', series = [], unit, yLabel = 'Depth (m)', height = 380 }: {
  data?: Row[]; y?: string; series?: (Series | string)[]; unit?: string; yLabel?: string; height?: number;
}) {
  const lines = styled(series);
  const rows = data.map((row) => ({ ...row, __y: Number(row[y]) })).filter((row) => Number.isFinite(row.__y)).sort((a, b) => a.__y - b.__y) as Row[];
  const values = lines.flatMap((line) => rows.map((row) => row[line.key]).filter(isNumber));
  if (!values.length) return <Nothing height={height} />;
  const [across, down] = [valueAxis(values), valueAxis(rows.map((row) => row.__y as number))];
  return (
    <div className="plot">
      {lines.length > 1 && <Legend items={lines} />}
      <ResponsiveContainer width="100%" height={height}>
        <LineChart layout="vertical" data={rows} margin={{ top: 14, right: 16, bottom: 20, left: 6 }}>
          <CartesianGrid stroke={colors.line} />
          <XAxis type="number" domain={across.domain} ticks={across.ticks} {...AXIS} tickFormatter={(v) => fmt.number(v)}
            label={unit ? { value: unit, position: 'insideBottom', dy: 16, fill: colors.soft, fontSize: 12 } : undefined} />
          <YAxis dataKey="__y" type="number" domain={down.domain} ticks={down.ticks} {...AXIS} width={62} tickFormatter={(v) => fmt.number(v)}
            label={{ value: yLabel, angle: -90, position: 'insideLeft', fill: colors.soft, fontSize: 12, style: { textAnchor: 'middle' } }} />
          <Tooltip isAnimationActive={false} cursor={{ stroke: colors.soft }} content={({ active, payload }) => (active && payload?.length ? (
            <div className="tip">
              <div className="tip-head">{yLabel}: {fmt.number((payload[0].payload as Row).__y)}</div>
              {lines.map((line) => <TipRow key={line.key} color={line.color} label={line.label} value={withUnit((payload[0].payload as Row)[line.key], unit)} />)}
            </div>
          ) : null)} />
          {lines.map((line) => <Line key={line.key} dataKey={line.key} stroke={line.color} strokeWidth={2.5} strokeDasharray={line.dashed ? '6 4' : undefined} style={glow(line.color)}
            dot={false} isAnimationActive={false} connectNulls />)}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------- One measure against another ----------
export function Scatter({ data = [], x, y, group, xLabel, yLabel, label, trend, height = 340 }: {
  data?: Row[]; x: string; y: string; group?: string; xLabel?: string; yLabel?: string; label?: string; trend?: boolean; height?: number;
}) {
  const rows = data.filter((row) => isNumber(row[x]) && isNumber(row[y]));
  if (!rows.length) return <Nothing height={height} />;
  const [across, up] = [valueAxis(rows.map((row) => row[x] as number)), valueAxis(rows.map((row) => row[y] as number))];
  const groups = styled(group ? [...new Set(rows.map((row) => String(row[group])))] : [yLabel ?? y]);
  const [mx, my] = [d3.mean(rows, (row) => row[x] as number)!, d3.mean(rows, (row) => row[y] as number)!];
  const slope = d3.sum(rows, (row) => ((row[x] as number) - mx) * ((row[y] as number) - my)) / d3.sum(rows, (row) => ((row[x] as number) - mx) ** 2);
  const ends = d3.extent(rows, (row) => row[x] as number) as [number, number];
  return (
    <div className="plot">
      {groups.length > 1 && <Legend items={groups} />}
      <ResponsiveContainer width="100%" height={height}>
        <ScatterChart margin={{ top: 14, right: 16, bottom: 20, left: 6 }}>
          <CartesianGrid stroke={colors.line} />
          <XAxis dataKey={x} type="number" domain={across.domain} ticks={across.ticks} {...AXIS} tickFormatter={(v) => fmt.number(v)}
            label={{ value: xLabel ?? x, position: 'insideBottom', dy: 16, fill: colors.soft, fontSize: 12 }} />
          <YAxis dataKey={y} type="number" domain={up.domain} ticks={up.ticks} {...AXIS} width={62} tickFormatter={(v) => fmt.number(v)}
            label={{ value: yLabel ?? y, angle: -90, position: 'insideLeft', fill: colors.soft, fontSize: 12, style: { textAnchor: 'middle' } }} />
          <Tooltip isAnimationActive={false} cursor={false} content={({ active, payload }) => (active && payload?.length ? (
            <div className="tip">
              {[label, group].map((name) => name && <div key={name} className="tip-head">{String((payload[0].payload as Row)[name] ?? '')}</div>)}
              <TipRow label={xLabel ?? x} value={fmt.number((payload[0].payload as Row)[x])} />
              <TipRow label={yLabel ?? y} value={fmt.number((payload[0].payload as Row)[y])} />
            </div>
          ) : null)} />
          {groups.map((one) => <Dots key={one.key} data={group ? rows.filter((row) => String(row[group]) === one.key) : rows} fill={one.color}
            fillOpacity={rows.length > 300 ? 0.35 : 0.8} isAnimationActive={false} />)}
          {trend && Number.isFinite(slope) && <ReferenceLine stroke={colors.ink} strokeWidth={1.5} strokeDasharray="6 4"
            segment={ends.map((at) => ({ x: at, y: my + slope * (at - mx) })) as [{ x: number; y: number }, { x: number; y: number }]} ifOverflow="hidden" />}
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------- Bars ----------
export function Bars({ data = [], x = 'name', y = 'value', unit, height, horizontal, diverging, color = colors.series[0] }: {
  data?: Row[]; x?: string; y?: string; unit?: string; height?: number; horizontal?: boolean; diverging?: boolean; color?: string;
}) {
  // x is the name and y the number, also when the bars lie down. A dashboard that has them the other way round means the same.
  if (!data.some((row) => isNumber(row[y])) && data.some((row) => isNumber(row[x]))) [x, y] = [y, x];

  const rows = data.filter((row) => isNumber(row[y]));
  if (!rows.length) return <Nothing height={height} />;
  const axis = valueAxis([0, ...rows.map((row) => row[y] as number)]);
  const tall = height ?? (horizontal ? Math.max(160, rows.length * 34 + 40) : 280);
  const longest = Math.min(170, 14 + 7 * Math.max(...rows.map((row) => String(row[x]).length)));
  const names = { dataKey: x, type: 'category', ...AXIS, interval: rows.length > 24 ? 'preserveStartEnd' : 0 } as const;
  const values = { type: 'number', domain: axis.domain, ticks: axis.ticks, ...AXIS, axisLine: false, tickFormatter: (v: number) => fmt.number(v) } as const;
  return (
    <ResponsiveContainer width="100%" height={tall}>
      <BarChart data={rows} layout={horizontal ? 'vertical' : 'horizontal'} margin={{ top: 14, right: horizontal ? 48 : 8, bottom: horizontal ? 16 : 0, left: 0 }}>
        <CartesianGrid horizontal={!horizontal} vertical={Boolean(horizontal)} stroke={colors.line} />
        {horizontal ? <XAxis {...values} label={unit ? { value: unit, position: 'insideBottomRight', dy: 14, fill: colors.soft, fontSize: 12 } : undefined} /> : <XAxis {...names} />}
        {horizontal ? <YAxis {...names} width={longest} /> : <YAxis {...values} width={54} label={unit ? { value: unit, position: 'insideTopLeft', dx: 8, dy: -14, fill: colors.soft, fontSize: 12 } : undefined} />}
        <Tooltip isAnimationActive={false} cursor={{ fill: 'rgb(255 255 255 / 0.06)' }} content={({ active, payload }) => (active && payload?.length
          ? <div className="tip"><TipRow label={String((payload[0].payload as Row)[x])} value={withUnit((payload[0].payload as Row)[y], unit)} /></div> : null)} />
        {diverging && (horizontal ? <ReferenceLine x={0} stroke={colors.soft} /> : <ReferenceLine y={0} stroke={colors.soft} />)}
        <Bar dataKey={y} maxBarSize={24} radius={horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]} isAnimationActive={false}
          label={horizontal && !diverging ? { position: 'right', fill: colors.ink, fontSize: 12, formatter: (v: unknown) => fmt.number(v) } : undefined}>
          {rows.map((row, n) => <Cell key={n} fill={diverging ? ((row[y] as number) < 0 ? colors.below : colors.above) : color} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

// ---------- A field of color: depth over time, or any two scales ----------
export function Heatmap({ data = [], x = 'time', y = 'depth', value = 'value', unit, scale = 'sequential', domain, reverseY, yLabel, height = 320 }: {
  data?: Row[]; x?: string; y?: string; value?: string; unit?: string; scale?: string; domain?: [number, number]; reverseY?: boolean; yLabel?: string; height?: number;
}) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [near, setNear] = useState<{ row: Row; left: number; top: number } | null>(null);
  const isTime = data.length > 0 && !isNumber(data[0][x]);
  const cells = useMemo(() => data.map((row) => ({ row, x: isTime ? ms(row[x]) : Number(row[x]), y: Number(row[y]), v: row[value] as number }))
    .filter((cell) => isNumber(cell.x) && isNumber(cell.y) && isNumber(cell.v)), [data, x, y, value, isTime]);
  const values = useMemo(() => cells.map((cell) => cell.v), [cells]);
  const paint = useScale(values, scale, domain);
  const steps = useMemo(() => [cells.map((c) => c.x), cells.map((c) => c.y)].map(usualStep), [cells]);
  const [left, bottom, top] = [56, 26, 8];
  const [w, h] = [Math.max(0, width - left - 8), height - bottom - top];
  const [xs, ys] = [d3.extent(cells, (c) => c.x) as [number, number], d3.extent(cells, (c) => c.y) as [number, number]];
  // A depth cell starts at its value and goes one step down; a time cell is centered on its time.
  const sx = d3.scaleLinear([xs[0] - steps[0] / 2, xs[1] + steps[0] / 2], [0, w]);
  const sy = d3.scaleLinear([ys[0], ys[1] + steps[1]], reverseY ? [0, h] : [h, 0]);
  const canvas = useCanvas(w, h, (pen) => {
    for (const cell of cells) {
      const [x0, y0, y1] = [sx(cell.x - steps[0] / 2), sy(cell.y), sy(cell.y + steps[1])];
      pen.fillStyle = paint.paint(cell.v);
      pen.fillRect(Math.floor(x0), Math.floor(Math.min(y0, y1)), Math.ceil(sx(cell.x + steps[0] / 2) - x0) + 1, Math.ceil(Math.abs(y1 - y0)) + 1);
    }
  });
  const index = useMemo(() => d3.quadtree(cells, (c) => c.x / (steps[0] || 1), (c) => (c.y + steps[1] / 2) / (steps[1] || 1)), [cells, steps]);
  if (!cells.length) return <Nothing height={height} />;

  const xTicks = isTime ? d3.scaleUtc([sx.domain()[0], sx.domain()[1]], [0, w]).ticks(Math.max(2, Math.floor(w / 90))).map(Number) : sx.ticks(Math.max(2, Math.floor(w / 80)));
  const xText = isTime ? (t: number) => timeTick(xs[1] - xs[0])(new Date(t)) : (v: number) => fmt.number(v);
  return (
    <div>
      <div className="heat" ref={box} style={{ height }} role="img" aria-label={`${yLabel ?? y} against ${x}, colored by ${value}`}>
        <div style={{ position: 'absolute', left, top, width: w, height: h }}>{canvas}</div>
        <svg width={width} height={height} style={{ position: 'absolute' }}
          onPointerLeave={() => setNear(null)}
          onPointerMove={(event) => {
            const frame = event.currentTarget.getBoundingClientRect();
            const [px, py] = [event.clientX - frame.left - left, event.clientY - frame.top - top];
            const cell = index.find(sx.invert(px) / (steps[0] || 1), sy.invert(py) / (steps[1] || 1), 1);
            setNear(cell && px >= 0 && px <= w ? { row: cell.row, left: px + left, top: py + top } : null);
          }}>
          <rect width={width} height={height} fill="transparent" />
          {xTicks.map((t) => <text key={t} x={left + sx(t)} y={height - 8} textAnchor="middle" fontSize="12" fill={colors.soft}>{xText(t)}</text>)}
          {sy.ticks(6).map((t) => <g key={t} transform={`translate(0 ${top + sy(t)})`}><line x1={left - 5} x2={left} stroke={colors.axis} /><text x={left - 9} dy="0.32em" textAnchor="end" fontSize="12" fill={colors.soft}>{fmt.number(t)}</text></g>)}
          {yLabel && <text transform={`translate(12 ${top + h / 2}) rotate(-90)`} textAnchor="middle" fontSize="12" fill={colors.soft}>{yLabel}</text>}
        </svg>
        {near && (
          <Floating left={near.left} top={near.top} width={width}>
            <TipRow label={yLabel ? '' : value} value={withUnit(near.row[value], unit)} />
            <div className="tip-head">{isTime ? fmt.dateTime(near.row[x] as When) : fmt.number(near.row[x])}</div>
            <div className="tip-head">{yLabel ?? y}: {fmt.number(near.row[y])}</div>
          </Floating>
        )}
      </div>
      <ScaleKey scale={paint} unit={unit} />
    </div>
  );
}

/** The usual distance between neighbors, so a gap in the data stays a gap in the picture. */
function usualStep(values: number[]) {
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  return d3.median(d3.pairs(sorted, (a, b) => b - a)) ?? 1;
}

function Floating({ left, top, width, children }: { left: number; top: number; width: number; children: ReactNode }) {
  const side: CSSProperties = left > width / 2 ? { right: width - left + 14 } : { left: left + 14 };
  return <div className="tip tip-float" style={{ ...side, top: Math.max(0, top - 20) }}>{children}</div>;
}

// ---------- The coast ----------
interface Place { lat: number; lon: number; value?: number | null; label?: string; detail?: ReactNode }
const TOWNS: [string, number, number][] = [['Seattle', 47.61, -122.33], ['Portland', 45.52, -122.68], ['Aberdeen', 46.98, -123.82], ['Newport', 44.64, -124.05], ['Coos Bay', 43.37, -124.22], ['Victoria', 48.43, -123.37],
  ['Eureka', 40.8, -124.16], ['San Francisco', 37.77, -122.42], ['Monterey', 36.6, -121.89], ['Santa Barbara', 34.42, -119.7], ['Los Angeles', 34.05, -118.24], ['San Diego', 32.72, -117.16]];
const NORTHWEST = { west: -126.2, east: -122, south: 42, north: 49 };
const LEAST = 3; // degrees from south to north, so that a few places close together still show where they are
const NO_CELLS: Place[] = [];
const RELIEF = { west: -128, east: -128 + (850 * 6.2) / 479, south: 49.4 - (1961 * 9) / 959, north: 49.4 }; // scripts/build_relief.py

/** The lit sea floor, once the browser has unpacked it. */
function useRelief() {
  const [picture, setPicture] = useState<HTMLImageElement>();
  useEffect(() => {
    const image = new Image();
    image.src = relief;
    image.decode().then(() => setPicture(image), () => undefined); // without it the map is plain, and still right
  }, []);
  return picture;
}

export function CoastMap({ points = NO_CELLS, cells = NO_CELLS, lines = [], unit, scale = 'sequential', domain, height = 460, onSelect }: {
  points?: Place[]; cells?: Place[]; lines?: { label?: string; color?: string; points: { lat: number; lon: number }[] }[];
  unit?: string; scale?: string; domain?: [number, number]; height?: number; onSelect?: (point: Place) => void;
}) {
  const [box, width] = useWidth<HTMLDivElement>();
  const svg = useRef<SVGSVGElement>(null);
  const zoomer = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const [view, setView] = useState(d3.zoomIdentity);
  const [near, setNear] = useState<{ place: Place; left: number; top: number } | null>(null);
  const clip = useId();
  const values = useMemo(() => [...points, ...cells].map((place) => place.value).filter(isNumber), [points, cells]);
  const paint = useScale(values, scale, domain);

  const project = useMemo(() => {
    const all = [...points, ...cells, ...lines.flatMap((line) => line.points)].filter((p) => isNumber(p.lat) && isNumber(p.lon));
    // The whole Northwest coast is in view as soon as anything on it is. California alone is shown by itself.
    const around = !all.length || all.some((p) => p.lat >= NORTHWEST.south) ? NORTHWEST : null;
    const [west, east] = d3.extent([...all.map((p) => p.lon), ...(around ? [around.west, around.east] : [])]) as [number, number];
    let [south, north] = d3.extent([...all.map((p) => p.lat), ...(around ? [around.south, around.north] : [])]) as [number, number];
    const more = Math.max(0, LEAST - (north - south)) / 2;
    const sea = around ? 0 : 1.5; // stations stand on the shore, and the water is what it is about
    [south, north] = [south - more, north + more];
    const frame = { type: 'MultiPoint', coordinates: [[west - sea, south], [east, north]] } as const;
    return d3.geoMercator().fitExtent([[14, 14], [Math.max(15, width - 14), height - 14]], frame as never);
  }, [width, height, points, cells, lines.length]);
  const at = (lon: number, lat: number) => view.apply(project([lon, lat]) as [number, number]);

  useEffect(() => {
    if (!svg.current) return;
    // Scrolling the page must not be caught by the map: the wheel zooms with Ctrl or Cmd, and a touch needs two fingers.
    const zoom = d3.zoom<SVGSVGElement, unknown>().scaleExtent([1, 14]).translateExtent([[-width * 0.3, -height * 0.3], [width * 1.3, height * 1.3]])
      .filter((event) => (event.type === 'wheel' ? event.ctrlKey || event.metaKey : event.touches ? event.touches.length > 1 : !event.button))
      .on('zoom', (event) => { setView(event.transform); setNear(null); });
    zoomer.current = zoom;
    d3.select(svg.current).call(zoom).style('touch-action', 'pan-x pan-y');
  }, [width, height]);
  const zoomBy = (times: number) => svg.current && zoomer.current && d3.select(svg.current).transition().duration(200).call(zoomer.current.scaleBy, times);

  const step = useMemo(() => [usualStep(cells.map((c) => c.lat)), usualStep(cells.map((c) => c.lon))], [cells]);
  const floor = useRelief();
  const canvas = useCanvas(width, height, (pen) => {
    if (floor) {
      // The picture is even in degrees and the map is not (Mercator), so it goes down in strips.
      const strips = 60;
      const tall = (RELIEF.north - RELIEF.south) / strips;
      pen.imageSmoothingQuality = 'high';
      for (let n = 0; n < strips; n++) {
        const [x0, y0] = at(RELIEF.west, RELIEF.north - n * tall);
        const [x1, y1] = at(RELIEF.east, RELIEF.north - (n + 1) * tall);
        pen.drawImage(floor, 0, (n * floor.height) / strips, floor.width, floor.height / strips, x0, y0, x1 - x0, y1 - y0 + 0.6);
      }
    }
    for (const cell of cells) {
      if (!isNumber(cell.value)) continue;
      const [x0, y0] = at(cell.lon - step[1] / 2, cell.lat + step[0] / 2);
      const [x1, y1] = at(cell.lon + step[1] / 2, cell.lat - step[0] / 2);
      if (x1 < 0 || y1 < 0 || x0 > width || y0 > height) continue;
      pen.fillStyle = paint.paint(cell.value);
      pen.fillRect(Math.floor(x0), Math.floor(y0), Math.ceil(x1 - x0) + 1, Math.ceil(y1 - y0) + 1);
    }
  });
  const shapes = useMemo(() => (width ? (land as { name: string; rings: [number, number][][] }[]).map((area) => ({
    name: area.name, path: area.rings.map((ring) => `M${ring.map((p) => project(p)!.map((n) => n.toFixed(1)).join(' ')).join('L')}Z`).join(''),
  })) : []), [project, width]);
  const index = useMemo(() => (cells.length ? d3.quadtree(cells, (c) => c.lon, (c) => c.lat) : null), [cells]);

  // Names go where there is room: the points first, then towns.
  const taken: [number, number, number, number][] = [[width - 46, 0, width, 84]]; // the zoom buttons
  const room = (x: number, y: number, text: string) => {
    const long = 10 + text.length * 6.8;
    for (const side of ['start', 'end'] as const) { // to the right of the point, or else to its left
      const from = side === 'start' ? x + 8 : x - 8 - long;
      const mine: [number, number, number, number] = [from, y - 8, from + long, y + 8];
      if (from < 0 || mine[2] > width || y < 8 || y > height - 8 || taken.some((t) => mine[0] < t[2] && mine[2] > t[0] && mine[1] < t[3] && mine[3] > t[1])) continue;
      taken.push(mine);
      return { x: side === 'start' ? x + 12 : x - 12, y: y + 4, textAnchor: side };
    }
    return null;
  };
  const dots = points.filter((p) => isNumber(p.lat) && isNumber(p.lon)).map((place) => ({ place, xy: at(place.lon, place.lat) }));
  dots.forEach(({ xy }) => taken.push([xy[0] - 7, xy[1] - 7, xy[0] + 7, xy[1] + 7]));

  return (
    <div>
      <div className="map" ref={box} style={{ height }}>
        {canvas}
        <svg ref={svg} width={width} height={height} role="group" aria-label="Map of the coast"
          onPointerLeave={() => setNear(null)}
          onPointerMove={(event) => {
            if (!index || event.buttons) return;
            const frame = event.currentTarget.getBoundingClientRect();
            const [px, py] = [event.clientX - frame.left, event.clientY - frame.top];
            const [lon, lat] = project.invert!(view.invert([px, py])) as [number, number];
            const cell = index.find(lon, lat, Math.max(...step));
            setNear(cell && isNumber(cell.value) ? { place: cell, left: px, top: py } : null);
          }}>
          <defs><clipPath id={clip}><rect width={width} height={height} /></clipPath></defs>
          <g clipPath={`url(#${clip})`}>
            <g transform={view.toString()}>
              {shapes.map((shape) => <path key={shape.name} d={shape.path} fill="#33454f" fillOpacity={cells.length ? 1 : 0.35} stroke="#cfe8ef" strokeOpacity="0.55" strokeWidth={0.8 / view.k} strokeLinejoin="round" />)}
            </g>
            {width > 0 && d3.range(31, 51, view.k > 3 ? 0.5 : 1).map((lat) => {
              const y = at(-125, lat)[1];
              return y > 14 && y < height - 4 && <g key={lat}><line x2={width} y1={y} y2={y} stroke="#cfe8f4" strokeOpacity="0.12" /><text x="6" y={y - 4} fontSize="11" fill={colors.soft} {...HALO}>{lat}°N</text></g>;
            })}
            {lines.map((line, n) => <path key={n} fill="none" stroke={line.color ?? colors.series[n % 8]} strokeWidth="2.5" strokeLinejoin="round" style={glow(line.color ?? colors.series[n % 8])}
              d={line.points.length ? `M${line.points.filter((p) => isNumber(p.lat) && isNumber(p.lon)).map((p) => at(p.lon, p.lat).join(' ')).join('L')}` : ''}><title>{line.label}</title></path>)}
            {dots.map(({ place, xy }, n) => (
              <g key={n} className="dot" transform={`translate(${xy[0]} ${xy[1]})`} tabIndex={0} role="button"
                aria-label={`${place.label ?? 'Point'}: ${withUnit(place.value, unit)}`}
                onPointerEnter={() => setNear({ place, left: xy[0], top: xy[1] })} onFocus={() => setNear({ place, left: xy[0], top: xy[1] })} onBlur={() => setNear(null)}
                onClick={() => onSelect?.(place)} onKeyDown={(event) => event.key === 'Enter' && onSelect?.(place)}>
                <circle r="14" fill="transparent" />
                <circle r={points.length > 60 ? 4.5 : 7} fill={isNumber(place.value) ? paint.paint(place.value) : colors.series[0]} stroke="#fff" strokeWidth={points.length > 60 ? 0.75 : 1.75}
                  style={isNumber(place.value) && points.length <= 60 ? glow(paint.paint(place.value).startsWith('#') ? paint.paint(place.value) : d3.color(paint.paint(place.value))!.formatHex()) : undefined} />
              </g>
            ))}
            <g pointerEvents="none" fontSize="12">
              {dots.map(({ place, xy }, n) => {
                const spot = place.label && room(xy[0], xy[1], place.label);
                return spot && <text key={n} {...spot} fontWeight="600" fill={colors.ink} {...HALO}>{place.label}</text>;
              })}
              {width > 0 && TOWNS.map(([name, lat, lon]) => {
                const [x, y] = at(lon, lat);
                const spot = x > 0 && !points.some((p) => p.label === name) && room(x, y, name);
                return spot && <text key={name} {...spot} fill={colors.soft} {...HALO}>{name}</text>;
              })}
            </g>
          </g>
        </svg>
        <div className="map-tools">
          <button type="button" className="small" aria-label="Zoom in" onClick={() => zoomBy(1.8)}>+</button>
          <button type="button" className="small" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.8)}>−</button>
        </div>
        {near && (
          <Floating left={near.left} top={near.top} width={width}>
            {near.place.value !== undefined && <b>{withUnit(near.place.value, unit)}</b>}
            <div>{near.place.label ?? `${fmt.number(near.place.lat)}°N, ${fmt.number(-near.place.lon)}°W`}</div>
            {near.place.detail && <div className="tip-head">{near.place.detail}</div>}
          </Floating>
        )}
      </div>
      <div className="plot" style={{ marginTop: 8, display: 'grid', gap: 6 }}>
        {values.length > 0 && <ScaleKey scale={paint} unit={unit} />}
        {lines.length > 1 && <Legend items={lines.map((line, n) => ({ label: line.label, color: line.color ?? colors.series[n % 8] }))} />}
      </div>
    </div>
  );
}

// ---------- Two big parts, each a script of its own, loaded the first time a dashboard uses it ----------
interface Parts { DashboardFlint: { Chart: (wish: FlintWish) => ReactNode }; DashboardCoast3d: { Sea: (wish: SeaWish) => ReactNode } }
const loading: { [K in keyof Parts]?: Promise<Parts[K]> } = {};
/** `name` is what the script calls itself, and what Frame.tsx calls its address. */
function load<K extends keyof Parts>(name: K): Promise<Parts[K]> {
  return (loading[name] as Promise<Parts[K]> | undefined) ?? ((loading as Record<K, Promise<Parts[K]>>)[name] = new Promise<Parts[K]>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content ?? '';
    script.onload = () => resolve((globalThis as unknown as Parts)[name]);
    script.onerror = () => {
      delete loading[name]; // so that the next try is a new one
      script.remove();
      reject(new Error('A part of this dashboard could not be loaded. Reload the page to try again.'));
    };
    document.head.append(script);
  }));
}
function usePart<K extends keyof Parts>(name: K) {
  const [part, setPart] = useState<Parts[K]>();
  const [failed, setFailed] = useState<Error>();
  useEffect(() => void load(name).then(setPart, setFailed), [name]);
  if (failed) throw failed;
  return part;
}

/** The forms the kit does not draw itself: flint.tsx. */
export function Flint({ data = [], chart, encodings, types, names, properties, interactions, height = 340 }: Partial<Omit<FlintWish, 'width' | 'colors' | 'ramps'>> & Pick<FlintWish, 'chart' | 'encodings'>) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const part = usePart('DashboardFlint');
  if (!data.length) return <Nothing height={height} />;
  return (
    <div className="flint" ref={ref} style={{ minHeight: part ? undefined : height }}>
      {part && width > 0 && <part.Chart {...{ data, chart, encodings, types, names, properties, interactions, width, height, colors }} ramps={RAMPS} />}
    </div>
  );
}

/** The public page's 3D coast: coast3d.tsx. A device that cannot draw it gets the flat map with the same points. */
export function Coast3D({ points = NO_CELLS, cells = NO_CELLS, sections, unit, cellsUnit, limit, cellsLimit, height = 520, onSelect }: Partial<Omit<SeaWish, 'onFail'>>) {
  const part = usePart('DashboardCoast3d');
  const [flat, setFlat] = useState(false);
  if (flat) return <CoastMap points={points} cells={cells} unit={cells.length ? cellsUnit : unit} scale="diverging" height={height} onSelect={onSelect} />;
  return (
    <div className="sea" style={{ height }}>
      {part && <part.Sea {...{ points, cells, sections, unit, cellsUnit, limit, cellsLimit, height, onSelect }} onFail={() => setFlat(true)} />}
    </div>
  );
}

// ---------- A table that sorts ----------
export function Table({ rows = [], columns }: { rows?: Row[]; columns?: ({ key: string; label?: string; digits?: number } | string)[] }) {
  const [sort, setSort] = useState<{ key: string; down: boolean } | null>(null);
  if (!rows.length) return <Nothing />;
  const shown = (columns ?? Object.keys(rows[0])).map((column) => (typeof column === 'string' ? { key: column, label: column, digits: undefined } : column));
  const ordered = sort ? [...rows].sort((a, b) => (sort.down ? d3.descending : d3.ascending)(a[sort.key] as string, b[sort.key] as string)) : rows;
  const numeric = (key: string) => rows.some((row) => isNumber(row[key]));
  const press = (key: string) => setSort((now) => ({ key, down: now?.key === key ? !now.down : numeric(key) }));
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>{shown.map((column) => (
            <th key={column.key} className={numeric(column.key) ? 'num' : ''} tabIndex={0} aria-sort={sort?.key === column.key ? (sort.down ? 'descending' : 'ascending') : 'none'}
              onClick={() => press(column.key)} onKeyDown={(event) => event.key === 'Enter' && press(column.key)}>
              {column.label ?? column.key}{sort?.key === column.key && (sort.down ? ' ↓' : ' ↑')}
            </th>
          ))}</tr>
        </thead>
        <tbody>
          {ordered.slice(0, 500).map((row, n) => (
            <tr key={n}>{shown.map((column) => {
              const cell = row[column.key];
              return <td key={column.key} className={isNumber(cell) ? 'num' : ''}>{isNumber(cell) ? fmt.number(cell, column.digits) : cell == null ? missing : String(cell)}</td>;
            })}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
