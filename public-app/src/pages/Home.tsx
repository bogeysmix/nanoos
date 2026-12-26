import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useParams } from 'react-router';
import { Loadable, SectionList, SITE_NAME, useFetch, type BuoyPanel, type CameraList, type Catalog, type GliderPanel, type MapField, type MapLayer, type MooringPanel, type Sections, type TideGaugePanel } from '@nanoos/shared';
import { coastNow, coastOver, crossings, earlierThan, DAY, indexAt, middle, overMap, peakAlong, timeAt, UPPER, warming, type Standing } from '../analysis';
import { AREAS, inside, offered, type Area, type Box } from '../coast/areas';
import { dateFor, mapPath, useMapLayers } from '../coast/layers';
import { BuoyPair } from '../panels/BuoyPair';
import { CameraLinks } from '../panels/CameraLinks';
import { CoastView } from '../coast/CoastView';
import { CoastStrip } from '../charts/CoastStrip';
import { Timeline } from '../charts/Timeline';
import { comparedTo, dayNumber, gliderPaths, lengthOf, mooringPath, noonOf, panelPath, past, PRESETS, presetsFor, sameSeason, type Period } from '../period';
import { once, useForPeriod, usePeriod } from '../usePeriod';
import { GaugePanel } from '../panels/GaugePanel';
import { GliderLines, type LineChoice } from '../panels/GliderLines';
import { MooringYear } from '../panels/MooringYear';
import { NotFound } from './NotFound';
import { between, dateRange, day, hour, inWords, UnitsProvider, UnitsSwitch, useUnits } from '../units';
import '../home.css';

const LONGEST = PRESETS.at(-1)!.days;

/** Conditions along one area of the coast. Moving to another keeps the page, and the 3D coast flies there. */
export function Home() {
  const { area: wanted } = useParams();
  const area = AREAS.find((a) => a.path === `/${wanted ?? ''}`);
  return area ? <UnitsProvider><Conditions area={area} /></UnitsProvider> : <NotFound />;
}

function Conditions({ area }: { area: Area }) {
  const units = useUnits();
  const { search } = useLocation(); // going to another area keeps the period
  // The newest month is always here: it is what the headline, the areas and the page's first view go by.
  const newest = useFetch<TideGaugePanel>('/public/panels/tide-gauges');
  const catalog = useFetch<Catalog>('/public/catalog');
  const record = catalog.data?.datasets.find((d) => d.id === 'tide-gauges')?.firstDataAt;
  // Periods are offered by an API that can answer for them. Without one the page is the past month.
  const { period, choose, today } = usePeriod(!!record && newest.data?.items[0]?.stepHours !== undefined);
  const first = record ? Math.max(dayNumber(record), today - LONGEST + 1) : today;

  const tides = useForPeriod(period, (p) => once<TideGaugePanel>(panelPath('tide-gauges', p)));
  const buoys = useForPeriod(period, (p) => once<BuoyPanel>(panelPath('buoys', p)));
  const water = useForPeriod(period, (p) => Promise.all(gliderPaths(p).map((path) => once<GliderPanel>(path))).then(joined));
  const chaba = useForPeriod(period, (p) => once<MooringPanel>(mooringPath(p)));
  const cameras = useFetch<CameraList>('/public/cameras');
  const sections = useFetch<Sections>('/public/sections');
  const layers = useMapLayers();
  const when = inWords(tides.period);
  const live = tides.period.to === today;
  const surface = useMapOf(layers.find((l) => l.id === 'sst-anomaly'), tides.period, area.box);
  useEffect(() => {
    document.title = area === AREAS[0] ? SITE_NAME : `${area.name}, ${SITE_NAME}`;
    return () => { document.title = SITE_NAME; };
  }, [area]);

  // Everything below is about this area: the panels hold the whole coast, so that changing area is instant.
  const areas = useMemo(() => offered(newest.data?.items ?? []), [newest.data]);
  const gauges = useMemo(() => (tides.data?.items ?? []).filter((g) => inside(area, g)), [tides.data, area]);
  const buoysHere = useMemo(() => (buoys.data?.items ?? []).filter((b) => inside(area, b)), [buoys.data, area]);
  const camerasHere = useMemo(() => (cameras.data?.cameras ?? []).filter((c) => inside(area, c)), [cameras.data, area]);
  const beachesHere = useMemo(() => camerasHere.filter((c) => c.kind === 'beach'), [camerasHere]); // the map marks the buoys themselves
  const mooring = chaba.data?.items.find((m) => inside(area, m));
  const now = useMemo(() => coastNow((newest.data?.items ?? []).filter((g) => inside(area, g)), Date.now()), [newest.data, area]);
  const over = useMemo(() => coastOver(gauges), [gauges]);
  const peak = useMemo(() => peakAlong(gauges), [gauges]);

  // The slider keeps its moment when the period changes around it, and goes to the end when it falls outside.
  const [moment, setMoment] = useState<number | null>(null);
  const last = Math.max(lastHour(gauges), 0);
  const asked = moment !== null && gauges[0] ? indexAt(gauges[0], moment) : -1;
  const hourIndex = asked >= 0 && asked <= last ? asked : last;
  const setHour = useCallback((i: number) => { if (gauges[0]) setMoment(timeAt(gauges[0], i)); }, [gauges]);
  const [gaugeChosen, setGauge] = useState<string | null>(null);
  const highestNow = gauges.reduce<typeof gauges[number] | undefined>((a, b) => ((b.latest.anomaly ?? -9) > (a?.latest.anomaly ?? -9) ? b : a), undefined);
  const gauge = gauges.find((g) => g.id === gaugeChosen) ?? highestNow;

  const against = useMemo(() => (water.period.preset === PRESETS[0]!.id ? undefined : (at: number) => comparedTo(water.period, at)), [water.period]);
  const lines = useMemo(() => (water.data?.items ?? []).filter((line) => line.columns.some((c) => c.lat !== null && c.lon !== null && inside(area, { lat: c.lat, lon: c.lon }))).map((line) => ({ line, all: crossings(line) })).filter(({ all }) => all.length > 0), [water.data, area]);
  const [picked, setPicked] = useState<Record<string, LineChoice>>({});
  const [lineId, setLine] = useState('trinidad-head');
  const choices = useMemo(() => lines.map(({ line, all }) => {
    const later = all.find((c) => c.id === picked[line.id]?.later) ?? all.at(-1);
    const earlier = all.find((c) => c.id === picked[line.id]?.earlier) ?? (later && earlierThan(all, later, against));
    return { line, all, later, earlier };
  }), [lines, picked, against]);
  const shown = useMemo(() => choices.map(({ line, later }) => ({ line, crossing: later })), [choices]);
  const toGlider = useCallback((id: string) => { setLine(id); goTo('gliders'); }, []);
  const [buoyChosen, setBuoy] = useState<string | null>(null);
  const toBuoy = useCallback((id: string) => { setBuoy(id); goTo('buoys'); }, []);

  // The line whose water changed most between its newest crossing and the one it is set against.
  const changed = useMemo(() => lines.flatMap(({ line, all }) => {
    const later = all.at(-1);
    const earlier = later && earlierThan(all, later, against);
    const by = later && earlier ? warming(earlier, later, line.depthStep) : null;
    // Over years only like seasons are worth a sentence: October is warmer than December in any of them.
    if (by !== null && lengthOf(water.period) >= 365 && !(sameSeason(middle(later!), middle(earlier!)) && middle(later!) - middle(earlier!) > 300 * DAY)) return [];
    return by === null ? [] : [{ line, later: later!, earlier: earlier!, by }];
  }).sort((a, b) => Math.abs(b.by) - Math.abs(a.by))[0], [lines, against, water.period]);

  const presets = presetsFor(first, today);
  const waiting = tides.loading && !!tides.data;
  return (
    <>
      {(areas.length > 1 || presets.length > 1) && (
        <div className="where-when" data-waiting={waiting}>
          {areas.length > 1 && (
            <nav className="areas" aria-label="Areas of the coast">
              {areas.map((a) => <NavLink key={a.id} to={{ pathname: a.path, search }} end preventScrollReset>{a.name}</NavLink>)}
            </nav>
          )}
          {presets.length > 1 && (
            <div className="periods" role="group" aria-label="Period">
              {presets.map((p) => <button key={p.id} type="button" aria-pressed={p.id === period.preset} onClick={() => choose(past(p, today))}>{p.label}</button>)}
              <button type="button" aria-pressed={!period.preset} onClick={() => goTo('timeline')}>{period.preset ? 'Any dates' : <><span className="wide">{dateRange(noonOf(period.from), noonOf(period.to))}</span><span className="narrow">Your dates</span></>}</button>
            </div>
          )}
          <p className="sr-only" role="status">{waiting ? 'Loading' : tides.data ? `Showing the coast ${when}` : ''}</p>
        </div>
      )}
      <div className="deck">
        <section className="now">
          <div className="now-head">
            {live ? (
              <>
                <h1>{newest.data ? headline(now, units, area) : newest.error ? `Ocean conditions along the ${area.coast} coast` : 'Reading the coast…'}</h1>
                {newest.data && now.state !== 'silent' && <p>Averaged over the 24 hours to {hour(now.newestAt)} Pacific, at {now.reporting} tide gauges.{!record && ' How rare that is, we can’t say yet: these records go back only a month.'}</p>}
              </>
            ) : (
              <>
                <h1>{headlineOver(over, units, area)}</h1>
                <p>{over.reporting ? `Averaged ${when}, at ${over.reporting} tide gauges.` : `${when[0]!.toUpperCase()}${when.slice(1)}.`}</p>
              </>
            )}
          </div>
          <ul className="now-facts">
            {surface && (
              <li>
                <b>{units.formatWarming(surface.mean)} {surface.mean < 0 ? 'cooler' : 'warmer'} than normal</b> was the average for the sea surface on this map
                on {day(`${surface.date}T20:00:00Z`)}. {surface.above === 1 ? 'All of it was above normal.' : surface.above > 0.99 ? 'Nearly all of it was above normal.' : `${Math.round(surface.above * 100)}% of it was above normal.`}
              </li>
            )}
            {peak && peak.value > 0 && (
              <li><b>{units.formatLevel(peak.value)} above prediction</b> was the most {when}, at {peak.gauge.name} on {day(peak.at)}.</li>
            )}
            {changed && Math.abs(changed.by) >= 0.3 && (
              <li>
                <b>{units.formatWarming(changed.by)} {changed.by > 0 ? 'warmer' : 'cooler'}</b> in the top {units.formatDepth(UPPER)} of water
                off {changed.line.name} between {between(changed.later.from, changed.later.to)} than at the same places
                between {between(changed.earlier.from, changed.earlier.to)}.
              </li>
            )}
          </ul>
          <UnitsSwitch />
        </section>
        {tides.error && <div className="deck-note"><Loadable loading={false} error={tides.error}>{null}</Loadable></div>}
        <CoastView area={area} ahead={areas.length > 1} gauges={gauges} gliders={shown} mooring={mooring} buoys={buoysHere} cameras={beachesHere} layers={layers}
          onBuoy={toBuoy} hourIndex={hourIndex} selected={gauge?.id ?? ''} onSelect={setGauge} onGlider={toGlider} />
        {gauges.length > 0 && <CoastStrip gauges={gauges} hourIndex={hourIndex} last={last} onHour={setHour} when={when} live={live} selected={gauge?.id ?? ''} onSelect={setGauge} />}
        {gauge && presets.length > 1 && <div id="timeline"><Timeline gauge={gauge} first={first} today={today} period={period} onPeriod={choose} /></div>}
      </div>

      <div className="wrap panels">
        {gauge && <GaugePanel gauges={gauges} gauge={gauge} hourIndex={hourIndex} when={when} today={today} onSelect={setGauge} />}
        {(!water.data || lines.length > 0) && (
          <Panel id="gliders" title="Under the surface">
            <Loadable loading={water.loading} error={water.error}>
              <GliderLines choices={choices} lineId={lineId} onLine={setLine} onPick={(id, choice) => setPicked((p) => ({ ...p, [id]: { ...p[id], ...choice } }))} />
            </Loadable>
          </Panel>
        )}
        {buoysHere.length > 0 && (
          <Panel id="buoys" title="Waves and water temperature at the buoys">
            <BuoyPair buoys={buoysHere} when={inWords(buoys.period)} live={buoys.period.to === today} chosen={buoyChosen} onChoose={setBuoy} />
          </Panel>
        )}
        {(mooring || (area === AREAS[0] && !chaba.data)) && (
          <Panel id="chaba" title="Surface temperature at the Cha’Ba mooring">
            <Loadable loading={chaba.loading} error={chaba.error}>{mooring && <MooringYear mooring={mooring} live={chaba.period.to === today} when={inWords(chaba.period)} chosen={chaba.period.preset !== PRESETS[0]!.id && lengthOf(chaba.period) < 365 ? chaba.period : null} />}</Loadable>
          </Panel>
        )}
        {camerasHere.length > 0 && <Panel id="cameras" title="See the coast"><CameraLinks cameras={camerasHere} /></Panel>}
        <Panel id="next" title="What the dashboard will cover">
          <Loadable loading={sections.loading} error={sections.error}>{sections.data && <SectionList sections={sections.data.sections} />}</Loadable>
        </Panel>
      </div>
    </>
  );
}

export function Panel({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return <section className="panel" id={id}><h2>{title}</h2>{children}</section>;
}

function goTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

/** Lines asked for in more than one stretch of time, put together again. */
function joined(parts: GliderPanel[]): GliderPanel {
  if (parts.length === 1) return parts[0]!;
  const lines = new Map<string, GliderPanel['items'][number]>();
  for (const line of parts.flatMap((p) => p.items)) {
    const before = lines.get(line.id);
    lines.set(line.id, before ? { ...line, columns: [...before.columns, ...line.columns], deployments: [...new Set([...before.deployments, ...line.deployments])] } : line);
  }
  return { ...parts.at(-1)!, items: [...lines.values()] };
}

/** The last day of a period on a layer, summed up over the part of the sea the 3D coast shows. */
function useMapOf(layer: MapLayer | undefined, period: Period, box: Box) {
  const [found, set] = useState<{ box: Box; date: string; mean: number; above: number } | null>(null);
  const date = layer && dateFor(layer, noonOf(period.to));
  useEffect(() => {
    if (!layer || !date) return;
    let here = true;
    once<MapField>(mapPath(layer.id, date, box)).then((field) => {
      const all = overMap(field, box);
      if (here) set(all && { box, date, ...all });
    }, () => { if (here) set(null); }); // the sentence is left out
    return () => { here = false; };
  }, [layer, date, box]);
  return found?.box === box && found.date === date ? found : null; // never another area's or day's number under this name
}

/** The newest hour in which most gauges have reported. */
function lastHour(gauges: TideGaugePanel['items']): number {
  const hours = gauges[0]?.anomaly.length ?? 0;
  for (let i = hours - 1; i >= 0; i--) if (gauges.filter((g) => g.anomaly[i] != null).length > gauges.length / 2) return i;
  return hours - 1;
}

function headline(now: ReturnType<typeof coastNow>, units: ReturnType<typeof useUnits>, { coast }: Area): string {
  switch (now.state) {
    case 'above': return `The sea is running ${units.levelRange(now.low, now.high)} above the predicted tide along the ${coast} coast`;
    case 'below': return `The sea is running ${units.levelRange(-now.high, -now.low)} below the predicted tide along the ${coast} coast`;
    case 'close': return `The sea is close to the predicted tide along the ${coast} coast`;
    case 'mixed': return `The sea is above the predicted tide at ${now.above} of ${now.reporting} gauges along the ${coast} coast`;
    case 'silent': return `No tide gauge on the ${coast} coast has reported in the past two days`;
  }
}

function headlineOver(over: Standing, units: ReturnType<typeof useUnits>, { coast }: Area): string {
  switch (over.state) {
    case 'above': return `The sea ran ${units.levelRange(over.low, over.high)} above the predicted tide along the ${coast} coast`;
    case 'below': return `The sea ran ${units.levelRange(-over.high, -over.low)} below the predicted tide along the ${coast} coast`;
    case 'close': return `The sea ran close to the predicted tide along the ${coast} coast`;
    case 'mixed': return `The sea ran above the predicted tide at ${over.above} of ${over.reporting} gauges along the ${coast} coast`;
    case 'silent': return `The tide gauges on the ${coast} coast have too few readings for these dates`;
  }
}
