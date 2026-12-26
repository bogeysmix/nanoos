import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Link } from 'react-router';
import type { Buoy, Camera, GliderLine, MapLayer, Mooring, TideGauge, WarningZone } from '@nanoos/shared';
import { DAY, valueAround, type Crossing, type Placed } from '../analysis';
import { css, gradient, LEVEL_LIMIT, levelColor, TEMPERATURE, temperatureColor } from '../colors';
import { day, monthAndYear, useUnits } from '../units';
import { inside, type Area } from './areas';
import { BLOCKS, LEVEL } from './geo';
import type { Measure, Now } from '../weather';
import { LayerTime } from './LayerTime';
import { colorOf, dateFor, formatValue, isPlain, limitOf, nameOf, noteOn, opensAt, ownTime, paintOf, useField, valueAt } from './layers';
import type { CoastScene, Project, View } from './scene';

export interface GliderShown { line: GliderLine; crossing: Crossing | undefined }
export interface Surface { layer: string; date?: string }
interface Props {
  area: Area;
  gauges: TideGauge[];
  gliders: GliderShown[];
  mooring: Mooring | undefined;
  buoys: Buoy[];
  cameras: Camera[];
  layers: MapLayer[];
  /** The layer on the sea, '' for none, and the day of one that has its own slider. */
  surface: Surface;
  onSurface: (surface: Surface) => void;
  /** Other areas can be visited: get their ground ready. */
  ahead: boolean;
  /** The moment shown, and where the gauges have it. */
  time: number;
  hourIndex: number;
  /** The weather, when it is what the map shows. It takes the place of what the instruments in the water say. */
  weather: { measure: Measure; readings: Now[]; selected: string; onSelect: (station: string) => void } | null;
  /** A kind of weather warning, and the middle of each zone it covers here. */
  warned: { name: string; zones: WarningZone[]; all: number } | null;
  onUnwarn: () => void;
  selected: string;
  onSelect: (gauge: string) => void;
  onGlider: (line: string) => void;
  onBuoy: (buoy: string) => void;
}

/** Something to label on the map. Of `many` that lie close together only some are drawn. */
interface Item { id: string; lon: number; lat: number; y: number; rank: number; many?: boolean; from?: number | null }

const VIEWS: { id: View; label: string }[] = [
  { id: 'sea', label: 'From the sea' },
  { id: 'above', label: 'From above' },
  { id: 'below', label: 'Under the surface' },
];
const ARROWS = <><kbd aria-label="left">←</kbd> <kbd aria-label="up">↑</kbd> <kbd aria-label="down">↓</kbd> <kbd aria-label="right">→</kbd></>;
const START = { gauges: true, gliders: true, mooring: true, buoys: true, cameras: false, grid: true, contours: true };
type Shown = typeof START;
const placed = (line: GliderLine) => line.columns.filter((c): c is Placed => c.lat !== null && c.lon !== null);

export function CoastView({ area, gauges, gliders, mooring, buoys: allBuoys, cameras, layers, surface: onSea, onSurface, ahead, time, hourIndex, weather, warned, onUnwarn, selected, onSelect, onGlider, onBuoy }: Props) {
  const units = useUnits();
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [scene, setScene] = useState<CoastScene | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<View>('sea');
  const [on, setOn] = useState<Shown>(START);
  const [open, setOpen] = useState(() => !matchMedia('(max-width: 860px)').matches);
  const [probe, setProbe] = useState<ReturnType<CoastScene['probe']>>(null);
  const layer = layers.find((l) => l.id === onSea.layer);
  const own = !!layer && ownTime(layer);
  const color = layer ? colorOf(layer) : null;
  const plain = !!layer && isPlain(layer);
  const setLayer = (id: string) => onSurface({ layer: id });
  const start = useRef(area);
  const labels = useRef(new Map<string, HTMLElement>());
  const place = useRef<(project: Project) => void>(() => {});

  const { field, date, failed: fieldFailed, none: noMap } = useField(layer, layer && (own ? onSea.date ?? opensAt(layer, Date.now()) : dateFor(layer, time)), area.box);
  const onMap = (p: { lon: number; lat: number }) => inside(area, p);
  const buoys = allBuoys.filter(onMap).map((b) => ({ ...b, warm: valueAround(b, b.temperature, time), waves: valueAround(b, b.waveHeight, time) }));
  // Two cameras on one roof are one mark.
  const spots = cameras.filter((c, i) => onMap(c) && cameras.findIndex((o) => o.lat === c.lat && o.lon === c.lon) === i);
  // A map of heights lifts the sea, and what floats on it goes up with it.
  const swell = (lon: number, lat: number) => (field?.unit === 'm' && !plain ? (valueAt(field, lon, lat) ?? 0) * LEVEL : 0);
  // The buoy at the mooring is the mooring's own: one mark for both.
  const surface = mooring && on.mooring ? buoys.find((b) => Math.hypot(b.lat - mooring.lat, b.lon - mooring.lon) < 0.03) : undefined;
  const hidden = useRef<HTMLParagraphElement>(null);
  const values = gauges.map((g) => g.anomaly[hourIndex] ?? null);

  // Put every label on its mark. The more important one keeps its words when two would overlap.
  place.current = (project) => {
    const items: Item[] = [
      ...(weather ? weather.readings : []).map(({ station: s, value, from }) => ({ id: s.id, lon: s.lon, lat: s.lat, y: 0, rank: s.id === weather!.selected ? 9999 : weather!.measure.notable(value), many: true, from })),
      ...(warned?.zones ?? []).map((z) => ({ id: `zone-${z.id}`, lon: z.lon, lat: z.lat, y: 0, rank: 99999 })),
      ...(on.gauges && !weather ? gauges : []).map((g, i) => ({ id: g.id, lon: g.lon, lat: g.lat, y: (values[i] ?? 0) * LEVEL, rank: g.id === selected ? 9 : Math.abs(values[i] ?? 0) })),
      ...(on.gliders ? gliders : []).flatMap(({ line, crossing }) => {
        const end = crossing?.columns.reduce((a, b) => (b.lon < a.lon ? b : a));
        return end ? [{ id: line.id, lon: end.lon, lat: end.lat, y: swell(end.lon, end.lat), rank: 5 }] : [];
      }),
      ...(on.buoys && !weather ? buoys : []).filter((b) => b !== surface).map((b) => ({ id: b.id, lon: b.lon, lat: b.lat, y: swell(b.lon, b.lat), rank: b.waves === null && b.warm === null ? 0 : 0.1, many: true })),
      ...(on.cameras ? spots : []).map((c) => ({ id: c.id, lon: c.lon, lat: c.lat, y: 0, rank: 3 })),
      ...(mooring && on.mooring && !weather ? [{ id: mooring.id, lon: mooring.lon, lat: mooring.lat, y: 0.19 + swell(mooring.lon, mooring.lat), rank: 4 }] : []),
    ].sort((a, b) => b.rank - a.rank);
    const taken: DOMRect[] = [];
    const dots: { x: number; y: number }[] = [];
    let covered = 0;
    // With weather on, a value never lies over another station: first every mark gets its place, then the words that fit.
    const worded: (() => void)[] = [];
    const { width = 0, height = 0 } = box.current?.getBoundingClientRect() ?? {};
    for (const { text, lon, lat } of area.degrees) {
      const label = labels.current.get(text);
      const at = on.grid ? project(lon, lat, 0) : null;
      if (label) label.style.cssText = at ? `transform: translate(${at.x}px, ${at.y}px)` : 'display: none';
    }
    for (const { id, lon, lat, y, many, from } of items) {
      const label = labels.current.get(id);
      const words = label?.lastElementChild as HTMLElement | null;
      if (!label || !words) continue;
      const at = project(lon, lat, y);
      const seen = !!at && at.x > 0 && at.y > 0 && at.x < width && at.y < height;
      // Of marks that would lie on each other, the more important stays. Zooming in parts them.
      const buried = seen && many && dots.some((d) => Math.hypot(d.x - at.x, d.y - at.y) < (weather ? 21 : 17));
      if (buried) covered++;
      const shown = seen && !buried;
      if (shown) dots.push(at);
      label.style.visibility = shown ? 'visible' : 'hidden';
      if (!at || !shown) continue;
      label.style.transform = `translate(${at.x}px, ${at.y}px)`;
      const gap = from != null ? 17 : 12; // an arrow is wider than a dot
      if (from != null) {
        // An arrow points where the wind goes, over the map as it is turned now.
        const to = ((from + 180) * Math.PI) / 180;
        const ahead = project(lon + (Math.sin(to) * 0.2) / Math.cos((lat * Math.PI) / 180), lat + Math.cos(to) * 0.2, y);
        if (ahead) (label.firstElementChild as HTMLElement).style.transform = `rotate(${Math.atan2(ahead.y - at.y, ahead.x - at.x)}rad)`;
      }
      worded.push(() => {
        // Words go to the right of the mark, or the left when there is no room.
        const [w, h] = [words.offsetWidth, words.offsetHeight];
        const edge = width > 860 ? width - 280 : width - 4; // the layer list is over the rest
        const left = at.x + gap + w > edge && at.x - gap - w > 4;
        const fits = left || at.x + gap + w <= edge;
        label.dataset.side = left ? 'left' : 'right';
        const rect = new DOMRect(left ? at.x - gap - w : at.x - 6, at.y - h / 2, w + gap + 6, h);
        const clear = fits && taken.every((t) => rect.right < t.left || rect.left > t.right || rect.bottom < t.top || rect.top > t.bottom)
          && (!weather || id === weather.selected || !dots.some((d) => d !== at && d.x > rect.left - 8 && d.x < rect.right + 8 && d.y > rect.top - 6 && d.y < rect.bottom + 6));
        label.dataset.words = String(clear);
        if (clear) taken.push(rect);
      });
    }
    for (const put of worded) put();
    if (hidden.current) hidden.current.textContent = weather && !weather.readings.length ? `There are no ${weather.measure.name.toLowerCase()} readings for this time.` : covered ? `Zoom in for ${covered} more ${weather ? 'weather station' : 'buoy'}${covered === 1 ? '' : 's'}.` : '';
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
        made.start(start.current);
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
  useEffect(() => scene?.draw(), [scene, selected, units, on, weather, warned]);
  useEffect(() => {
    scene?.setMooring(mooring ?? null);
  }, [scene, mooring]);
  useEffect(() => {
    if (!scene) return;
    scene.keepLines(gliders.map(({ line }) => line.id));
    for (const { line, crossing } of gliders) scene.setCurtain(line.id, placed(line), crossing, line.depthStep);
  }, [scene, gliders]);
  useEffect(() => scene?.setField(field, layer ? limitOf(layer) : 1, color), [scene, field, layer]);
  useEffect(() => scene?.show(weather ? { ...on, gauges: false, mooring: false } : on), [scene, on, !weather]);
  useEffect(() => {
    if (!scene) return;
    setProbe(null);
    scene.setArea(area).catch(() => {}); // the instruments still show, without ground under them
  }, [scene, area]);
  // The rest of the coast is fetched when the page has nothing else to do, so that going there is a flight and not a wait.
  useEffect(() => {
    if (!scene || !ahead) return;
    const timer = setTimeout(() => BLOCKS.forEach((_, block) => scene.lay(block).catch(() => {})), 2500);
    return () => clearTimeout(timer);
  }, [scene, ahead]);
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
  const look = (id: View) => {
    setView(id);
    scene?.setView(id);
  };
  const said = (b: typeof buoys[number]) => [b.warm !== null && units.formatTemperature(b.warm), b.waves !== null && `${units.formatWave(b.waves)} waves`].filter(Boolean).join(', ') || 'no data';
  const seaValue = field && probe && probe.metres < 0 ? valueAt(field, probe.lon, probe.lat) : null;
  const toggle = (key: keyof Shown, label: string) => (
    <label><input type="checkbox" checked={on[key]} onChange={(e) => setOn({ ...on, [key]: e.target.checked })} />{label}</label>
  );

  return (
    <div className="coast" id="coast">
      <div className="coast-stage" ref={box} onKeyDown={(e) => {
        const chosen = VIEWS[Number(e.key) - 1];
        if (chosen && !e.ctrlKey && !e.metaKey && !e.altKey) look(chosen.id);
      }}>
        {failed ? (
          <p className="coast-failed">This device could not draw the 3D coast. Everything on it is also in the charts below.</p>
        ) : (
          <>
            <canvas ref={canvas} onPointerMove={point} onPointerDown={point} onPointerLeave={() => setProbe(null)} tabIndex={0} role="application"
              aria-label="3D map of the coast and seafloor, with a column at each tide gauge" aria-describedby="coast-keys" />
            {scene && area.degrees.map(({ text }) => <span key={text} ref={keep(text)} className="degree" aria-hidden="true">{text}</span>)}
            {scene && weather?.readings.map(({ station: s, value, from }) => (
              <button key={s.id} type="button" ref={keep(s.id)} className={from === null ? 'mark mark-weather' : 'mark mark-weather mark-wind'} aria-pressed={s.id === weather.selected} onClick={() => weather.onSelect(s.id)}
                style={{ '--mark': css(weather.measure.color(value)) } as React.CSSProperties}>
                {from === null ? <i /> : <svg viewBox="0 0 28 28" aria-hidden="true"><path d="M3 11.5h11V6l11 8-11 8v-5.5H3z" /></svg>}
                <span><b>{weather.measure.format(units, value)}</b> <em>{s.name}</em></span>
              </button>
            ))}
            {scene && warned?.zones.map((z) => (
              <span key={z.id} ref={keep(`zone-${z.id}`)} className="mark mark-warning">
                <svg viewBox="0 0 20 18" aria-hidden="true"><path d="M10 1 19 17H1Z" /><path d="M10 7v4.5M10 13.4v1.6" /></svg><span>{z.name}</span>
              </span>
            ))}
            {scene && !weather && on.gauges && gauges.map((g, i) => (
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
            {scene && !weather && on.buoys && buoys.filter((b) => b !== surface).map((b) => (
              <button key={b.id} type="button" ref={keep(b.id)} className="mark mark-buoy" onClick={() => onBuoy(b.id)}
                style={{ '--mark': b.warm === null ? '#8da1af' : `rgb(${temperatureColor(b.warm).map(Math.round).join(' ')})` } as React.CSSProperties}>
                <i /><span>{b.name} <b>{said(b)}</b></span>
              </button>
            ))}
            {scene && on.cameras && spots.map((c) => (
              <Link key={c.id} ref={keep(c.id)} className="mark mark-camera" to={`/cameras?camera=${c.id}`}>
                <i /><span>{c.name.split(',')[0]} camera</span>
              </Link>
            ))}
            {scene && !weather && on.mooring && mooring && (
              <a ref={keep(mooring.id)} className="mark mark-mooring" href="#chaba">
                <i /><span>{mooring.name} {surface && (surface.warm !== null || surface.waves !== null) ? <b>{said(surface)}</b> : <small>last good {day(mooring.newestDataAt)}</small>}</span>
              </a>
            )}
            {warned && (
              <p className="warned" role="status">
                <span><b>{warned.name}</b> A mark stands in the middle of each area{warned.all > warned.zones.length && `. ${warned.all - warned.zones.length} more lie outside this map`}.</span>
                <button type="button" onClick={onUnwarn}>Remove</button>
              </p>
            )}
            <div className="readout" aria-hidden="true">
              {probe ? (
                <>
                  <span>{probe.lat.toFixed(2)}°N&ensp;{(-probe.lon).toFixed(2)}°W</span>
                  {probe.metres < 0 ? `Seafloor ${units.formatDepth(-probe.metres)} down` : `Land, ${units.formatDepth(probe.metres)} high`}
                  {layer && seaValue !== null && <b>{nameOf(layer)}: {formatValue(seaValue, layer.unit, units, plain)}</b>}
                </>
              ) : <span><span className="with-mouse">Point at</span><span className="with-touch">Tap</span> the sea to read it.</span>}
            </div>
            <div className="layers" data-open={open}>
              <button type="button" className="layers-open" aria-expanded={open} onClick={() => setOpen(!open)}>Map layers</button>
              {open && (
                <div className="layers-body">
                  {layers.length > 0 && (
                    <fieldset>
                      <legend>Sea surface</legend>
                      <label><input type="radio" name="surface" checked={!layer} onChange={() => setLayer('')} />Clear water</label>
                      {layers.map((l) => <label key={l.id}><input type="radio" name="surface" checked={l === layer} onChange={() => setLayer(l.id)} />{nameOf(l)}</label>)}
                    </fieldset>
                  )}
                  <fieldset>
                    <legend>Instruments</legend>
                    {!weather && toggle('gauges', 'Tide gauges')}
                    {!weather && on.gauges && (
                      <Legend title="Against the predicted tide" background={gradient(levelColor, -LEVEL_LIMIT, LEVEL_LIMIT)}
                        ends={[units.formatDifference(-LEVEL_LIMIT), '0', units.formatDifference(LEVEL_LIMIT)]} />
                    )}
                    {toggle('gliders', 'Glider sections')}
                    {on.gliders && (
                      <Legend title="Water temperature" background={gradient(temperatureColor, ...TEMPERATURE)}
                        ends={[units.formatTemperature(TEMPERATURE[0]), units.formatTemperature(TEMPERATURE[1])]} />
                    )}
                    {!weather && mooring && toggle('mooring', 'Cha’Ba mooring')}
                    {!weather && allBuoys.length > 0 && toggle('buoys', 'Buoys: temperature, waves')}
                    {cameras.length > 0 && toggle('cameras', 'Beach cameras')}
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
          <p className="coast-more" ref={hidden} />
          <details className="how">
            <summary>How to move the map</summary>
            <div className="controls" id="coast-keys">
              <p className="with-mouse"><b>Move</b> Drag, or {ARROWS}</p>
              <p className="with-mouse"><b>Turn</b> Right-drag, <kbd>Shift</kbd> and drag, or <kbd>Shift</kbd> {ARROWS}</p>
              <p className="with-mouse"><b>Zoom</b> Pinch, <kbd>Ctrl</kbd> and scroll, or <kbd>+</kbd> <kbd>−</kbd></p>
              <p className="with-mouse"><b>Views</b> <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd></p>
              <p className="with-mouse">Click the map before using keys.</p>
              <p className="with-touch"><b>Move and zoom</b> Two fingers</p>
              <p className="with-touch"><b>Turn</b> One finger, sideways</p>
            </div>
          </details>
          <div className="switch" role="group" aria-label="View">
            {VIEWS.map(({ id, label }) => (
              <button key={id} type="button" aria-pressed={view === id} onClick={() => look(id)}>{label}</button>
            ))}
          </div>
          {layer && (
            <>
              {plain ? <Legend title={nameOf(layer)} background={gradient(paintOf(layer), 0, limitOf(layer))} ends={[0, limitOf(layer)].map((v) => formatValue(v, layer.unit, units, true))} /> : (
                <Legend title={nameOf(layer)} background={gradient(paintOf(layer), -limitOf(layer), limitOf(layer))}
                  ends={[-limitOf(layer), 0, limitOf(layer)].map((v) => (v ? formatValue(v, layer.unit, units) : 'normal'))} />
              )}
              {own && <LayerTime key={layer.id} layer={layer} date={onSea.date ?? opensAt(layer, Date.now())} onDate={(date) => onSurface({ layer: layer.id, date })} />}
              <p className="coast-hint">
                {noMap ? 'There is no map for this day.' : fieldFailed ? 'This day could not be loaded.' : field ? <>Map for <b>{layer.every === 'month' ? monthAndYear(`${date}T20:00:00Z`) : day(`${date}T20:00:00Z`)}</b>.</> : 'Loading…'} {layer.baseline && `Normal is ${layer.baseline}.`} {noteOn(layer)} Source: {layer.source}.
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
