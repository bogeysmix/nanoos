import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { GliderLine, Mooring, TideGauge } from '@nanoos/shared';
import { DAY, HOUR, type Crossing, type Placed } from '../analysis';
import { differenceColor, gradient, LEVEL_LIMIT, levelColor, TEMPERATURE, temperatureColor } from '../colors';
import { day, useUnits } from '../units';
import { LEVEL } from './geo';
import { dateFor, formatValue, limitOf, useField, useMapLayers, valueAt } from './layers';
import type { CoastScene, Project, View } from './scene';

export interface GliderShown { line: GliderLine; crossing: Crossing | undefined }
interface Props {
  gauges: TideGauge[];
  gliders: GliderShown[];
  mooring: Mooring | undefined;
  hourIndex: number;
  selected: string;
  onSelect: (gauge: string) => void;
  onGlider: (line: string) => void;
}

const VIEWS: { id: View; label: string }[] = [
  { id: 'sea', label: 'From the sea' },
  { id: 'above', label: 'From above' },
  { id: 'below', label: 'Under the surface' },
];
const DEGREES = [
  ...[42, 44, 46, 48].map((lat) => ({ lon: -128, lat, text: `${lat}°N` })),
  ...[-127, -126, -125].map((lon) => ({ lon, lat: 40.4, text: `${-lon}°W` })),
];
const START = { gauges: true, gliders: true, mooring: true, grid: true, contours: true };
type Shown = typeof START;
const placed = (line: GliderLine) => line.columns.filter((c): c is Placed => c.lat !== null && c.lon !== null);

export function CoastView({ gauges, gliders, mooring, hourIndex, selected, onSelect, onGlider }: Props) {
  const units = useUnits();
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [scene, setScene] = useState<CoastScene | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<View>('sea');
  const [on, setOn] = useState<Shown>(START);
  const [open, setOpen] = useState(() => !matchMedia('(max-width: 860px)').matches);
  const [probe, setProbe] = useState<ReturnType<CoastScene['probe']>>(null);
  const layers = useMapLayers();
  const [layerId, setLayer] = useState('');
  const layer = layers.find((l) => l.id === layerId);
  const labels = useRef(new Map<string, HTMLElement>());
  const place = useRef<(project: Project) => void>(() => {});

  const time = gauges[0] ? Date.parse(gauges[0].startAt) + hourIndex * HOUR : Date.now();
  const { field, date, failed: fieldFailed } = useField(layer, layer && dateFor(layer, time));
  const values = gauges.map((g) => g.anomaly[hourIndex] ?? null);

  // Put every label on its mark. The more important one keeps its words when two would overlap.
  place.current = (project) => {
    const items = [
      ...(on.gauges ? gauges : []).map((g, i) => ({ id: g.id, lon: g.lon, lat: g.lat, y: (values[i] ?? 0) * LEVEL, rank: g.id === selected ? 9 : Math.abs(values[i] ?? 0) })),
      ...(on.gliders ? gliders : []).flatMap(({ line, crossing }) => {
        const end = crossing?.columns.reduce((a, b) => (b.lon < a.lon ? b : a));
        return end ? [{ id: line.id, lon: end.lon, lat: end.lat, y: 0, rank: 5 }] : [];
      }),
      ...(mooring && on.mooring ? [{ id: mooring.id, lon: mooring.lon, lat: mooring.lat, y: 0.19, rank: 4 }] : []),
    ].sort((a, b) => b.rank - a.rank);
    const taken: DOMRect[] = [];
    const { width = 0, height = 0 } = box.current?.getBoundingClientRect() ?? {};
    for (const { text, lon, lat } of DEGREES) {
      const label = labels.current.get(text);
      const at = on.grid ? project(lon, lat, 0) : null;
      if (label) label.style.cssText = at ? `transform: translate(${at.x}px, ${at.y}px)` : 'display: none';
    }
    for (const { id, lon, lat, y } of items) {
      const label = labels.current.get(id);
      const words = label?.lastElementChild as HTMLElement | null;
      if (!label || !words) continue;
      const at = project(lon, lat, y);
      const shown = !!at && at.x > 0 && at.y > 0 && at.x < width && at.y < height;
      label.style.visibility = shown ? 'visible' : 'hidden';
      if (!at || !shown) continue;
      label.style.transform = `translate(${at.x}px, ${at.y}px)`;
      // Words go to the right of the mark, or the left when there is no room.
      const [w, h] = [words.offsetWidth, words.offsetHeight];
      const edge = width > 860 ? width - 280 : width - 4; // the layer list is over the rest
      const left = at.x + 12 + w > edge && at.x - 12 - w > 4;
      const fits = left || at.x + 12 + w <= edge;
      label.dataset.side = left ? 'left' : 'right';
      const rect = new DOMRect(left ? at.x - 12 - w : at.x - 6, at.y - h / 2, w + 18, h);
      const clear = fits && taken.every((t) => rect.right < t.left || rect.left > t.right || rect.bottom < t.top || rect.top > t.bottom);
      label.dataset.words = String(clear);
      if (clear) taken.push(rect);
    }
  };

  useEffect(() => {
    let made: CoastScene | null = null;
    let gone = false;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const watch = new ResizeObserver(([entry]) => made?.resize(entry!.contentRect.width, entry!.contentRect.height));
    // Loaded apart from the page, so the words and charts never wait for the 3D code.
    import('./scene')
      .then(async ({ CoastScene }) => {
        if (gone || !canvas.current || !box.current) return;
        made = new CoastScene(canvas.current, (project) => place.current(project), still);
        watch.observe(box.current);
        setScene(made);
        await made.load();
      })
      .catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
      watch.disconnect();
      made?.dispose();
      setScene(null);
    };
  }, []);

  useEffect(() => {
    scene?.setColumns(gauges.map((g, i) => ({ id: g.id, lon: g.lon, lat: g.lat, value: values[i] ?? null })));
  }, [scene, gauges, hourIndex]);
  useEffect(() => scene?.draw(), [scene, selected, units, on]);
  useEffect(() => {
    if (scene && mooring) scene.setMooring(mooring.lon, mooring.lat);
  }, [scene, mooring]);
  useEffect(() => {
    if (scene) for (const { line, crossing } of gliders) scene.setCurtain(line.id, placed(line), crossing, line.depthStep);
  }, [scene, gliders]);
  useEffect(() => scene?.setField(field, layer ? limitOf(layer) : 1), [scene, field, layer]);
  useEffect(() => scene?.show(on), [scene, on]);
  useEffect(() => {
    if (!scene) return;
    for (const { line } of gliders) {
      const near = placed(line).findLast((c) => Date.parse(c.at) <= time + DAY / 2);
      scene.setVessel(line.id, near && time - Date.parse(near.at) < 1.5 * DAY ? near : null);
    }
  }, [scene, gliders, time]);

  const keep = (id: string) => (element: HTMLElement | null) => {
    if (element) labels.current.set(id, element);
    else labels.current.delete(id);
  };

  const point = (e: PointerEvent) => {
    const at = canvas.current!.getBoundingClientRect();
    setProbe(e.buttons ? null : scene?.probe(e.clientX - at.left, e.clientY - at.top) ?? null);
  };
  const seaValue = field && probe && probe.metres < 0 ? valueAt(field, probe.lon, probe.lat) : null;
  const toggle = (key: keyof Shown, label: string) => (
    <label><input type="checkbox" checked={on[key]} onChange={(e) => setOn({ ...on, [key]: e.target.checked })} />{label}</label>
  );

  return (
    <div className="coast">
      <div className="coast-stage" ref={box}>
        {failed ? (
          <p className="coast-failed">This device could not draw the 3D coast. Everything on it is also in the charts below.</p>
        ) : (
          <>
            <canvas ref={canvas} onPointerMove={point} onPointerDown={point} onPointerLeave={() => setProbe(null)} aria-label="3D view of the coast and seafloor, with a column at each tide gauge" role="img" />
            {scene && DEGREES.map(({ text }) => <span key={text} ref={keep(text)} className="degree" aria-hidden="true">{text}</span>)}
            {scene && on.gauges && gauges.map((g, i) => (
              <button key={g.id} type="button" ref={keep(g.id)} className="mark" aria-pressed={g.id === selected} onClick={() => onSelect(g.id)}
                style={{ '--mark': `rgb(${levelColor(values[i] ?? 0).map(Math.round).join(' ')})` } as React.CSSProperties}>
                <i /><span>{g.name} <b>{values[i] == null ? 'no data' : units.formatDifference(values[i]!)}</b></span>
              </button>
            ))}
            {scene && on.gliders && gliders.map(({ line, crossing }) => crossing && (
              <button key={line.id} type="button" ref={keep(line.id)} className="mark mark-glider" onClick={() => onGlider(line.id)}>
                <i /><span>{line.name} glider <small>{day(crossing.from)} to {day(crossing.to)}</small></span>
              </button>
            ))}
            {scene && on.mooring && mooring && (
              <a ref={keep(mooring.id)} className="mark mark-mooring" href="#chaba">
                <i /><span>{mooring.name} <small>last good {day(mooring.newestDataAt)}</small></span>
              </a>
            )}
            <div className="readout" aria-hidden="true">
              {probe ? (
                <>
                  <span>{probe.lat.toFixed(2)}°N&ensp;{(-probe.lon).toFixed(2)}°W</span>
                  {probe.metres < 0 ? `Seafloor ${units.formatDepth(-probe.metres)} down` : `Land, ${units.formatDepth(probe.metres)} high`}
                  {layer && seaValue !== null && <b>{layer.title} {formatValue(seaValue, layer.unit, units)}</b>}
                </>
              ) : <span>Point at the sea to read it. Drag to turn.</span>}
            </div>
            <div className="layers" data-open={open}>
              <button type="button" className="layers-open" aria-expanded={open} onClick={() => setOpen(!open)}>Map layers</button>
              {open && (
                <div className="layers-body">
                  {layers.length > 0 && (
                    <fieldset>
                      <legend>Sea surface</legend>
                      <label><input type="radio" name="surface" checked={!layer} onChange={() => setLayer('')} />Clear water</label>
                      {layers.map((l) => <label key={l.id}><input type="radio" name="surface" checked={l === layer} onChange={() => setLayer(l.id)} />{l.title}</label>)}
                    </fieldset>
                  )}
                  <fieldset>
                    <legend>Instruments</legend>
                    {toggle('gauges', 'Tide gauges')}
                    {on.gauges && (
                      <Legend title="Above or below the predicted tide" background={gradient(levelColor, -LEVEL_LIMIT, LEVEL_LIMIT)}
                        ends={[units.formatDifference(-LEVEL_LIMIT), '0', units.formatDifference(LEVEL_LIMIT)]} />
                    )}
                    {toggle('gliders', 'Glider sections')}
                    {on.gliders && (
                      <Legend title="Water temperature" background={gradient(temperatureColor, ...TEMPERATURE)}
                        ends={[units.formatTemperature(TEMPERATURE[0]), units.formatTemperature(TEMPERATURE[1])]} />
                    )}
                    {toggle('mooring', 'Cha’Ba mooring')}
                  </fieldset>
                  <fieldset>
                    <legend>Chart</legend>
                    {toggle('contours', 'Depth lines')}
                    {toggle('grid', 'Latitude and longitude')}
                  </fieldset>
                </div>
              )}
            </div>
            <div className="zoom" role="group" aria-label="Zoom">
              <button type="button" aria-label="Zoom in" onClick={() => scene?.zoom(0.75)}>+</button>
              <button type="button" aria-label="Zoom out" onClick={() => scene?.zoom(1.33)}>−</button>
            </div>
          </>
        )}
      </div>
      {!failed && (
        <div className="coast-bar">
          <div className="switch" role="group" aria-label="View">
            {VIEWS.map(({ id, label }) => (
              <button key={id} type="button" aria-pressed={view === id} onClick={() => { setView(id); scene?.setView(id); }}>{label}</button>
            ))}
          </div>
          {layer && (
            <>
              <Legend title={layer.title} background={gradient(differenceColor(limitOf(layer)), -limitOf(layer), limitOf(layer))}
                ends={[-limitOf(layer), 0, limitOf(layer)].map((v) => (v ? formatValue(v, layer.unit, units) : 'normal'))} />
              <p className="coast-hint">
                {fieldFailed ? 'This day could not be loaded.' : field ? <>Satellite map for <b>{day(`${date}T20:00:00Z`)}</b>.</> : 'Loading…'} {layer.baseline && `Normal is the ${layer.baseline}.`} {layer.source}
              </p>
            </>
          )}
          {!layer && <p className="coast-hint">Heights and depths are stretched, most of all near the surface.</p>}
        </div>
      )}
    </div>
  );
}

export function Legend({ title, background, ends }: { title: string; background: string; ends: string[] }) {
  return (
    <div className="legend">
      <span>{title}</span>
      <i style={{ background }} />
      <div>{ends.map((text, i) => <span key={i}>{text}</span>)}</div>
    </div>
  );
}
