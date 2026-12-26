// The public page's 3D coast, for dashboards. The scene is the same code (public-app/src/coast/scene.ts), so what is
// done there to the sea floor, the light or the controls shows here too. A second script, because 3D is big: kit.tsx
// asks for it the first time a dashboard uses <Coast3D>.
import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import type { GliderLine, MapField } from '@nanoos/shared';
import { crossings, type Placed } from '../../public-app/src/analysis';
import { css, differenceColor, gradient, LEVEL_LIMIT, levelColor, TEMPERATURE, temperatureColor } from '../../public-app/src/colors';
import { AREAS, inside } from '../../public-app/src/coast/areas';
import { LEVEL } from '../../public-app/src/coast/geo';
import { CoastScene, type Project, type View } from '../../public-app/src/coast/scene';

interface Place { lat: number; lon: number; value?: number | null; label?: string; detail?: ReactNode }
export interface SeaWish {
  /** Columns that stand on the sea, up or down from it by their value. */
  points: Place[];
  /** One day of a map, laid over the sea. */
  cells: Place[];
  /** Glider lines: the newest crossing in the rows hangs in the water as a curtain, colored by temperature. */
  sections?: { label?: string; rows: Record<string, unknown>[] }[];
  unit?: string;
  cellsUnit?: string;
  /** The value that has the full height and color. */
  limit?: number;
  cellsLimit?: number;
  height: number;
  onSelect?: (point: Place) => void;
  onFail: () => void;
}

const VIEWS: [View, string][] = [['sea', 'From the sea'], ['above', 'From above'], ['below', 'Under the surface']];
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isPlace = (p: Place) => isNumber(p.lat) && isNumber(p.lon);
/** The part of the coast that holds the most of these places. The Pacific Northwest when it is a tie. */
const areaOf = (places: Place[]) => AREAS.map((area) => ({ area, count: places.filter((p) => inside(area, p)).length })).reduce((a, b) => (b.count > a.count ? b : a)).area;
const written = (value: number, unit = '', sign = false) =>
  `${sign && value > 0 ? '+' : ''}${value.toLocaleString('en-US', { maximumFractionDigits: 2 }).replace('-', '−')}${unit && ` ${unit}`}`;
/** A round number a little above the largest value, so that the scale's ends read well. */
function reach(values: number[]) {
  const most = Math.max(...values.map(Math.abs), 0) || 1;
  const size = 10 ** Math.floor(Math.log10(most));
  return ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => n * size >= most * 0.999) ?? 10) * size;
}
function usualStep(values: number[]) {
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  const steps = sorted.slice(1).map((v, i) => v - sorted[i]!).sort((a, b) => a - b);
  return steps[steps.length >> 1] ?? 1;
}

/** Cells to the grid the scene reads: rows from the north, gaps as null. */
function fieldOf(cells: Place[], unit = ''): MapField | null {
  const known = cells.filter((c) => isNumber(c.lat) && isNumber(c.lon));
  if (known.length < 4) return null;
  const step = usualStep(known.map((c) => c.lat));
  const [west, east] = [Math.min(...known.map((c) => c.lon)), Math.max(...known.map((c) => c.lon))];
  const [south, north] = [Math.min(...known.map((c) => c.lat)), Math.max(...known.map((c) => c.lat))];
  const [width, height] = [Math.round((east - west) / step) + 1, Math.round((north - south) / step) + 1];
  if (width * height > 400_000) return null;
  const values: (number | null)[] = Array(width * height).fill(null);
  for (const c of known) if (isNumber(c.value)) values[Math.round((north - c.lat) / step) * width + Math.round((c.lon - west) / step)] = c.value;
  return { id: '', date: '', unit, west, north, step, width, height, values };
}

/** Rows of { time, lat, lon, depth, temperature } to the newest crossing of a glider's line. */
function curtainOf(rows: Record<string, unknown>[]) {
  const depths = rows.map((row) => Number(row.depth)).filter(Number.isFinite);
  const step = usualStep(depths);
  const count = Math.round(Math.max(...depths, 0) / step) + 1;
  const columns = new Map<string, Placed>();
  for (const row of rows) {
    const [at, lat, lon, depth] = [String(row.time), Number(row.lat), Number(row.lon), Number(row.depth)];
    if (!row.time || !Number.isFinite(lat + lon + depth) || count > 2000) continue;
    if (!columns.has(at)) columns.set(at, { at, lat, lon, offshore: 0, temperature: Array(count).fill(null) });
    if (isNumber(row.temperature)) columns.get(at)!.temperature[Math.floor(depth / step + 1e-6)] = row.temperature;
  }
  const track = [...columns.values()].sort((a, b) => a.at.localeCompare(b.at));
  if (track.length < 2) return null;
  const newest = crossings({ columns: track } as unknown as GliderLine).at(-1) ?? { id: '', from: track[0]!.at, to: track.at(-1)!.at, columns: track };
  return { track, newest, step };
}

const Scale = ({ title, background, ends }: { title: string; background: string; ends: string[] }) => (
  <div className="sea-scale"><span>{title}</span><i style={{ background }} /><div>{ends.map((end) => <span key={end}>{end}</span>)}</div></div>
);

export function Sea({ points, cells, sections, unit, cellsUnit, limit, cellsLimit, height, onSelect, onFail }: SeaWish) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scales = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<CoastScene | null>(null);
  const [view, setView] = useState<View>('sea');
  const [probe, setProbe] = useState<ReturnType<CoastScene['probe']>>(null);
  const labels = useRef<(HTMLElement | null)[]>([]);
  const place = useRef<(project: Project) => void>(() => {});
  const wanted = useRef<(() => void) | null>(null); // somebody waits to read the canvas (picture.ts)

  const field = useMemo(() => fieldOf(cells, cellsUnit), [cells, cellsUnit]);
  const curtains = useMemo(() => (sections ?? []).flatMap(({ label = 'Glider', rows = [] }) => {
    const curtain = curtainOf(rows);
    return curtain ? [{ label, ...curtain }] : [];
  }), [sections]);
  const area = useMemo(() => {
    const standing = points.filter(isPlace);
    return areaOf(standing.length ? standing : curtains.length ? curtains.flatMap((c) => c.track) : cells.filter(isPlace));
  }, [points, curtains, cells]);
  const known = useMemo(() => points.filter((p) => isPlace(p) && inside(area, p)), [points, area]);
  const values = known.map((p) => p.value).filter(isNumber);
  const most = limit ?? reach(values);
  const mostOnMap = cellsLimit ?? reach(cells.map((c) => c.value).filter(isNumber));
  const signed = values.some((v) => v < 0);
  // The scene draws water levels, up to LEVEL_LIMIT metres. Any other measure is brought to that size.
  const size = (value: number) => (value / most) * LEVEL_LIMIT;

  const marks = [
    ...known.map((p) => ({ lon: p.lon, lat: p.lat, y: isNumber(p.value) ? Math.max(-1, Math.min(1, p.value / most)) * LEVEL_LIMIT * LEVEL : 0, rank: isNumber(p.value) ? Math.abs(p.value / most) : 0 })),
    ...curtains.map(({ newest }) => { const end = newest.columns.reduce((a, b) => (b.lon < a.lon ? b : a)); return { lon: end.lon, lat: end.lat, y: 0, rank: 5 }; }),
  ];
  // Put every label on its mark. The larger value keeps its words when two would overlap.
  place.current = (project) => {
    const { width = 0, height: tall = 0 } = box.current?.getBoundingClientRect() ?? {};
    const { offsetLeft = 0, offsetTop = 0, offsetWidth = 0, offsetHeight = 0 } = scales.current ?? {};
    const taken: number[][] = [[offsetLeft - 4, offsetTop - 4, offsetLeft + offsetWidth, offsetTop + offsetHeight + 4]]; // words stay clear of the scales
    marks.map((mark, n) => ({ ...mark, n })).sort((a, b) => b.rank - a.rank).forEach(({ lon, lat, y, n }) => {
      const label = labels.current[n];
      const words = label?.lastElementChild as HTMLElement | null;
      if (!label || !words) return;
      const at = project(lon, lat, y);
      const shown = !!at && at.x > 0 && at.y > 0 && at.x < width && at.y < tall;
      label.style.visibility = shown ? 'visible' : 'hidden';
      if (!at || !shown) return;
      label.style.transform = `translate(${at.x}px, ${at.y}px)`;
      const [w, h] = [words.offsetWidth, words.offsetHeight];
      const beside = at.y + h / 2 > taken[0]![1]! && at.y - h / 2 < taken[0]![3]! && at.x < taken[0]![0]!;
      const edge = beside ? taken[0]![0]! : width - 4;
      const left = at.x + 12 + w > edge && at.x - 12 - w > 4;
      label.dataset.side = left ? 'left' : 'right';
      const mine = [left ? at.x - 12 - w : at.x - 6, at.y - h / 2, left ? at.x + 6 : at.x + 12 + w, at.y + h / 2];
      const clear = (left || mine[2]! <= edge) && taken.every((t) => mine[2]! < t[0]! || mine[0]! > t[2]! || mine[3]! < t[1]! || mine[1]! > t[3]!);
      label.dataset.words = String(clear);
      if (clear) taken.push(mine);
    });
  };

  useEffect(() => {
    let gone = false;
    let made: CoastScene | undefined;
    const watch = new ResizeObserver(([entry]) => made?.resize(entry!.contentRect.width, entry!.contentRect.height));
    try {
      made = new CoastScene(canvas.current!, (project) => { wanted.current?.(); wanted.current = null; place.current(project); }, matchMedia('(prefers-reduced-motion: reduce)').matches, 0, 1.3);
      watch.observe(box.current!);
      made.start(area);
      setScene(made);
      made.load().catch(() => !gone && onFail());
      // What is drawn can only be read in the same moment, so a picture is taken when the scene has just drawn.
      canvas.current!.addEventListener('picture', (event) => {
        event.preventDefault();
        wanted.current = (event as CustomEvent<() => void>).detail;
        made?.draw();
      });
    } catch {
      onFail(); // no WebGL here
    }
    return () => {
      gone = true;
      watch.disconnect();
      made?.dispose();
    };
  }, []);
  useEffect(() => { scene?.setArea(area).catch(onFail); }, [scene, area]);
  const drawn = useRef(0);
  useEffect(() => {
    if (!scene) return;
    // A column that is no longer asked for is emptied, because the scene keeps them by name.
    const all = Array.from({ length: Math.max(drawn.current, known.length) }, (_, n) => known[n]);
    scene.setColumns(all.map((p, n) => ({ id: String(n), lon: p?.lon ?? 0, lat: p?.lat ?? 0, value: isNumber(p?.value) ? Math.max(-LEVEL_LIMIT, Math.min(LEVEL_LIMIT, size(p.value))) : null })));
    drawn.current = all.length;
  }, [scene, known, most]);
  useEffect(() => scene?.setField(field, mostOnMap), [scene, field, mostOnMap]);
  useEffect(() => curtains.forEach(({ track, newest, step }, n) => scene?.setCurtain(String(n), track, newest, step)), [scene, curtains]);

  const point = (event: PointerEvent) => {
    const frame = canvas.current!.getBoundingClientRect();
    setProbe(event.buttons ? null : scene?.probe(event.clientX - frame.left, event.clientY - frame.top) ?? null);
  };
  const under = field && probe && probe.metres < 0
    ? field.values[Math.round((field.north - probe.lat) / field.step) * field.width + Math.round((probe.lon - field.west) / field.step)] : null;
  return (
    <div className="sea-stage" ref={box} style={{ height }}>
      <canvas ref={canvas} tabIndex={0} role="img" aria-label="3D map of the coast and the sea floor" onPointerMove={point} onPointerDown={point} onPointerLeave={() => setProbe(null)} />
      {scene && known.map((p, n) => (
        <button key={`${n}`} type="button" className="mark" ref={(el) => { labels.current[n] = el; }} onClick={() => onSelect?.(p)}
          style={{ '--mark': isNumber(p.value) ? css(levelColor(size(p.value))) : '#7d95a5' } as React.CSSProperties}>
          <i /><span>{p.label} <b>{isNumber(p.value) ? written(p.value, unit, signed) : 'no data'}</b></span>
        </button>
      ))}
      {scene && curtains.map(({ label, newest }, n) => (
        <div key={`s${n}`} className="mark mark-line" ref={(el) => { labels.current[known.length + n] = el; }}>
          <i /><span>{label} <small>{[newest.from, newest.to].map((t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })).join(' to ')}</small></span>
        </div>
      ))}
      <div className="layers" ref={scales}>
        {values.length > 0 && <Scale title={`Columns${unit ? `, ${unit}` : ''}`} background={gradient(levelColor, signed ? -LEVEL_LIMIT : 0, LEVEL_LIMIT)} ends={[written(signed ? -most : 0), ...(signed ? ['0'] : []), written(most)]} />}
        {field && <Scale title={`Sea surface${cellsUnit ? `, ${cellsUnit}` : ''}`} background={gradient(differenceColor(mostOnMap), -mostOnMap, mostOnMap)} ends={[written(-mostOnMap), '0', written(mostOnMap)]} />}
        {curtains.length > 0 && <Scale title="Sections, water temperature, °C" background={gradient(temperatureColor, ...TEMPERATURE)} ends={TEMPERATURE.map(String)} />}
      </div>
      <div className="zoom" role="group" aria-label="Zoom">
        <button type="button" aria-label="Zoom in" onClick={() => scene?.zoom(0.75)}>+</button>
        <button type="button" aria-label="Zoom out" onClick={() => scene?.zoom(1.33)}>−</button>
      </div>
      <div className="readout" aria-hidden="true">
        {probe ? `${probe.lat.toFixed(2)}°N ${(-probe.lon).toFixed(2)}°W, ${probe.metres < 0 ? `sea floor ${written(Math.round(-probe.metres), 'm')} down` : 'land'}${isNumber(under) ? `, surface ${written(under, cellsUnit, true)}` : ''}` : 'Drag to turn it'}
      </div>
      <div className="toggle views" role="group" aria-label="View">
        {VIEWS.map(([id, label]) => <button key={id} type="button" aria-pressed={view === id} onClick={() => { setView(id); scene?.setView(id); }}>{label}</button>)}
      </div>
    </div>
  );
}
