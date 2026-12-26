import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { NavLink, useParams } from 'react-router';
import { api, Loadable, SectionList, SITE_NAME, useFetch, type BuoyPanel, type CameraList, type GliderPanel, type MapField, type MapLayer, type MooringPanel, type Sections, type TideGaugePanel } from '@nanoos/shared';
import { coastNow, crossings, earlierThan, overMap, UPPER, warming } from '../analysis';
import { AREAS, inside, offered, type Area, type Box } from '../coast/areas';
import { mapPath, useMapLayers } from '../coast/layers';
import { BuoyPair } from '../panels/BuoyPair';
import { CameraLinks } from '../panels/CameraLinks';
import { CoastView } from '../coast/CoastView';
import { CoastStrip } from '../charts/CoastStrip';
import { GaugePanel } from '../panels/GaugePanel';
import { GliderLines, type LineChoice } from '../panels/GliderLines';
import { MooringYear } from '../panels/MooringYear';
import { NotFound } from './NotFound';
import { between, day, hour, UnitsProvider, UnitsSwitch, useUnits } from '../units';
import '../home.css';

/** Conditions along one area of the coast. Moving to another keeps the page, and the 3D coast flies there. */
export function Home() {
  const { area: wanted } = useParams();
  const area = AREAS.find((a) => a.path === `/${wanted ?? ''}`);
  return area ? <UnitsProvider><Conditions area={area} /></UnitsProvider> : <NotFound />;
}

function Conditions({ area }: { area: Area }) {
  const units = useUnits();
  const tides = useFetch<TideGaugePanel>('/public/panels/tide-gauges');
  const water = useFetch<GliderPanel>('/public/panels/gliders');
  const chaba = useFetch<MooringPanel>('/public/panels/chaba-surface-temperature');
  const buoys = useFetch<BuoyPanel>('/public/panels/buoys');
  const cameras = useFetch<CameraList>('/public/cameras');
  const sections = useFetch<Sections>('/public/sections');
  const layers = useMapLayers();
  const surface = useNewestMap(layers.find((l) => l.id === 'sst-anomaly'), area.box);
  useEffect(() => {
    document.title = area === AREAS[0] ? SITE_NAME : `${area.name}, ${SITE_NAME}`;
    return () => { document.title = SITE_NAME; };
  }, [area]);

  // Everything below is about this area: the panels hold the whole coast, so that changing area is instant.
  const areas = useMemo(() => offered(tides.data?.items ?? []), [tides.data]);
  const gauges = useMemo(() => (tides.data?.items ?? []).filter((g) => inside(area, g)), [tides.data, area]);
  const buoysHere = useMemo(() => (buoys.data?.items ?? []).filter((b) => inside(area, b)), [buoys.data, area]);
  const camerasHere = useMemo(() => (cameras.data?.cameras ?? []).filter((c) => inside(area, c)), [cameras.data, area]);
  const mooring = chaba.data?.items.find((m) => inside(area, m));
  const now = useMemo(() => coastNow(gauges, Date.now()), [gauges]);

  const [hourChosen, setHour] = useState<number | null>(null);
  const last = Math.max(lastHour(gauges), 0);
  const hourIndex = hourChosen ?? last;
  const [gaugeChosen, setGauge] = useState<string | null>(null);
  const highest = gauges.reduce<typeof gauges[number] | undefined>((a, b) => ((b.latest.anomaly ?? -9) > (a?.latest.anomaly ?? -9) ? b : a), undefined);
  const gauge = gauges.find((g) => g.id === gaugeChosen) ?? highest;

  const lines = useMemo(() => (water.data?.items ?? []).filter((line) => line.columns.some((c) => c.lat !== null && c.lon !== null && inside(area, { lat: c.lat, lon: c.lon }))).map((line) => ({ line, all: crossings(line) })), [water.data, area]);
  const [picked, setPicked] = useState<Record<string, LineChoice>>({});
  const [lineId, setLine] = useState('trinidad-head');
  const choices = useMemo(() => lines.map(({ line, all }) => {
    const later = all.find((c) => c.id === picked[line.id]?.later) ?? all.at(-1);
    const earlier = all.find((c) => c.id === picked[line.id]?.earlier) ?? (later && earlierThan(all, later));
    return { line, all, later, earlier };
  }), [lines, picked]);
  const shown = useMemo(() => choices.map(({ line, later }) => ({ line, crossing: later })), [choices]);
  const toGlider = useCallback((id: string) => { setLine(id); goTo('gliders'); }, []);
  const [buoyChosen, setBuoy] = useState<string | null>(null);
  const toBuoy = useCallback((id: string) => { setBuoy(id); goTo('buoys'); }, []);

  // The line whose water changed most between its newest crossing and one about a month before.
  const changed = useMemo(() => lines.flatMap(({ line, all }) => {
    const later = all.at(-1);
    const earlier = later && earlierThan(all, later);
    const by = later && earlier ? warming(earlier, later, line.depthStep) : null;
    return by === null ? [] : [{ line, later: later!, earlier: earlier!, by }];
  }).sort((a, b) => Math.abs(b.by) - Math.abs(a.by))[0], [lines]);

  return (
    <>
      <div className="deck">
        {areas.length > 1 && (
          <nav className="areas" aria-label="Areas of the coast">
            {areas.map((a) => <NavLink key={a.id} to={a.path} end preventScrollReset>{a.name}</NavLink>)}
          </nav>
        )}
        <section className="now">
          <div className="now-head">
            <h1>{tides.data ? headline(now, units, area) : tides.error ? `Ocean conditions along the ${area.coast} coast` : 'Reading the coast…'}</h1>
            {tides.data && now.state !== 'silent' && <p>Averaged over the 24 hours to {hour(now.newestAt)} Pacific, at {now.reporting} tide gauges. How rare that is, we can’t say yet: these records go back only a month.</p>}
          </div>
          <ul className="now-facts">
            {surface && (
              <li>
                <b>{units.formatWarming(surface.mean)} {surface.mean < 0 ? 'cooler' : 'warmer'} than normal</b> was the average for the sea surface on this map
                on {day(`${surface.date}T20:00:00Z`)}. {surface.above === 1 ? 'All of it was above normal.' : surface.above > 0.99 ? 'Nearly all of it was above normal.' : `${Math.round(surface.above * 100)}% of it was above normal.`}
              </li>
            )}
            {now.peak && now.peak.value > 0 && (
              <li><b>{units.formatLevel(now.peak.value)} above prediction</b> was the most in the past 30 days, at {now.peak.gauge.name} on {day(now.peak.at)}.</li>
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
        <CoastView area={area} ahead={areas.length > 1} gauges={gauges} gliders={shown} mooring={mooring} buoys={buoysHere} cameras={camerasHere} layers={layers}
          onBuoy={toBuoy} hourIndex={hourIndex} selected={gauge?.id ?? ''} onSelect={setGauge} onGlider={toGlider} />
        {gauges.length > 0 && <CoastStrip gauges={gauges} hourIndex={hourIndex} last={last} onHour={setHour} selected={gauge?.id ?? ''} onSelect={setGauge} />}
      </div>

      <div className="wrap panels">
        {gauge && <GaugePanel gauges={gauges} gauge={gauge} hourIndex={hourIndex} onSelect={setGauge} />}
        {(!water.data || lines.length > 0) && (
          <Panel id="gliders" title="Under the surface">
            <Loadable loading={water.loading} error={water.error}>
              <GliderLines choices={choices} lineId={lineId} onLine={setLine} onPick={(id, choice) => setPicked((p) => ({ ...p, [id]: { ...p[id], ...choice } }))} />
            </Loadable>
          </Panel>
        )}
        {buoysHere.length > 0 && (
          <Panel id="buoys" title="Waves and water temperature at the buoys">
            <BuoyPair buoys={buoysHere} chosen={buoyChosen} onChoose={setBuoy} />
          </Panel>
        )}
        {(mooring || (area === AREAS[0] && !chaba.data)) && (
          <Panel id="chaba" title="Surface temperature at the Cha’Ba mooring">
            <Loadable loading={chaba.loading} error={chaba.error}>{mooring && <MooringYear mooring={mooring} />}</Loadable>
          </Panel>
        )}
        {camerasHere.length > 0 && <Panel id="cameras" title="See the beach live"><CameraLinks cameras={camerasHere} /></Panel>}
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

/** The newest day of a layer, summed up over the part of the sea the 3D coast shows. */
function useNewestMap(layer: MapLayer | undefined, box: Box) {
  const [found, set] = useState<{ box: Box; date: string; mean: number; above: number } | null>(null);
  const date = layer?.dates.at(-1);
  useEffect(() => {
    if (!layer || !date) return;
    let here = true;
    api.get<MapField>(mapPath(layer.id, date, box)).then((field) => {
      const all = overMap(field, box);
      if (here) set(all && { box, date, ...all });
    }, () => { if (here) set(null); }); // the sentence is left out
    return () => { here = false; };
  }, [layer, date, box]);
  return found?.box === box ? found : null; // never the last area's number under this one's name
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
