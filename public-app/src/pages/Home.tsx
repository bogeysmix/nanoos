import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useParams, useSearchParams } from 'react-router';
import { api, Loadable, SITE_NAME, useFetch, type BuoyPanel, type CameraList, type Catalog, type ForecastPanel, type GliderPanel, type MapField, type MapLayer, type MooringPanel, type TideGaugePanel, type WarningPanel, type WaveForecastPanel, type WeatherPanel as Weather } from '@nanoos/shared';
import { coastNow, coastOver, crossings, earlierThan, DAY, indexAt, middle, overMap, peakAlong, timeAt, UPPER, warming, type Standing } from '../analysis';
import { AREAS, inside, offered, type Area, type Box } from '../coast/areas';
import { dateFor, mapPath, useMapLayers } from '../coast/layers';
import { BuoyPair } from '../panels/BuoyPair';
import { CameraPhotos } from '../panels/CameraPhotos';
import { CoastView, type Surface } from '../coast/CoastView';
import { MeasureBar } from '../coast/MeasureBar';
import { levelColor } from '../colors';
import { CoastStrip } from '../charts/CoastStrip';
import { Timeline } from '../charts/Timeline';
import { comparedTo, dayNumber, gliderPaths, lengthOf, mooringPath, noonOf, panelPath, past, PRESETS, presetsFor, sameSeason, type Period } from '../period';
import { once, useEvery, useForPeriod, usePeriod } from '../usePeriod';
import { Later } from '../Later';
import { More } from '../More';
import { goTo, PageMenu, type Part } from '../PageMenu';
import { nearestTo, placesOf, type Spot } from '../place';
import { WavesAhead, WeekAhead } from '../panels/Ahead';
import { Ecosystem } from '../panels/Ecosystem';
import { FloodDays } from '../panels/FloodDays';
import { SeaSince } from '../panels/SeaSince';
import { GaugePanel } from '../panels/GaugePanel';
import { GliderLines, type LineChoice } from '../panels/GliderLines';
import { MooringLine, MooringYear } from '../panels/MooringYear';
import { Warnings } from '../panels/Warnings';
import { WeatherPanel } from '../panels/WeatherPanel';
import { along, clockOf, grouped, MEASURES, middles, measures, readingsAt, reporting, spread, strongest, type Measure } from '../weather';
import { NotFound } from './NotFound';
import { between, dateRange, day, hour, inWords, UnitsProvider, UnitsSwitch, useUnits } from '../units';
import '../home.css';

const NOW: Part = { id: 'now', name: 'Right now' };
const AHEAD: Part = { id: 'ahead', name: 'The days ahead' };
const LONG: Part = { id: 'long-view', name: 'The long view' };
const LIFE: Part = { id: 'ecosystem', name: 'Ecosystem' };
const BELOW: Part = { id: 'below', name: 'Under the surface' };
const ROWS = 14; // of weather stations in the strip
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
  // The weather is refreshed while the page is open. An API without any leaves out everything about it.
  const has = (id: string) => !!catalog.data?.datasets.find((d) => d.id === id)?.firstDataAt;
  const hasWeather = has('weather');
  const turn = useEvery(10);
  const weather = useForPeriod(period, (p) => (!hasWeather ? Promise.resolve(null) : (turn ? api.get<Weather> : once<Weather>)(panelPath('weather', p))), `${hasWeather} ${period.to === today && turn}`);
  const forecast = useNow<ForecastPanel>('/public/panels/weather-forecast', hasWeather, turn);
  const warnings = useNow<WarningPanel>('/public/panels/warnings', hasWeather, turn);
  const waves = useNow<WaveForecastPanel>('/public/panels/wave-forecast', has('wave-forecast'), 0);
  const cameras = useFetch<CameraList>('/public/cameras');
  const allLayers = useMapLayers();
  // The toxic algae model ends off southern Oregon. On a map of Washington its blank would read as good news.
  const layers = useMemo(() => allLayers.filter((l) => l.id !== 'toxic-algae' || area.box.north <= 43), [allLayers, area]);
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

  const stations = useMemo(() => (weather.data?.items ?? []).filter((s) => inside(area, s)), [weather.data, area]);
  const [params, setParams] = useSearchParams();
  const measure = stations.length ? MEASURES.find((m) => m.id === params.get('show')) ?? null : null;
  const setMeasure = (to: Measure | null) => setParams((before) => {
    const next = new URLSearchParams(before);
    if (to) next.set('show', to.id);
    else next.delete('show');
    return next;
  }, { preventScrollReset: true, replace: true });

  // The slider keeps its moment when the period changes around it, and goes to the end when it falls outside.
  const [moment, setMoment] = useState<number | null>(null);
  // The weather is hours newer than the gauges, so it brings its own clock.
  const measured = useMemo(() => (measure ? stations.filter((s) => measures(s, measure.key)) : []), [stations, measure]);
  const clock = useMemo(() => (measure ? clockOf(measured) : undefined) ?? gauges[0], [measured, measure, gauges]);
  const lists = useMemo(() => (measure && measured.length ? measured.map((s) => along(clockOf(measured)!, s, measure.key)) : gauges.map((g) => g.anomaly)), [measured, measure, gauges]);
  const last = Math.max(lastHour(lists), 0);
  const asked = moment !== null && clock ? indexAt(clock, moment) : -1;
  const step = asked >= 0 && asked <= last ? asked : last;
  const setStep = useCallback((i: number) => { if (clock) setMoment(timeAt(clock, i)); }, [clock]);
  const time = clock ? timeAt(clock, step) : Date.now();
  const hourIndex = useMemo(() => {
    const newestHour = Math.max(lastHour(gauges.map((g) => g.anomaly)), 0);
    return gauges[0] ? Math.min(Math.max(indexAt(gauges[0], time), 0), newestHour) : 0;
  }, [gauges, time]);
  const highestNow = gauges.reduce<typeof gauges[number] | undefined>((a, b) => ((b.latest.anomaly ?? -9) > (a?.latest.anomaly ?? -9) ? b : a), undefined);
  // One place for the whole page. Until someone chooses, it is where the sea stands highest above the prediction.
  const chosen = params.get('at');
  const place: Spot | undefined = gauges.find((g) => g.id === chosen) ?? buoysHere.find((b) => b.id === chosen) ?? stations.find((s) => s.id === chosen) ?? highestNow ?? buoysHere[0];
  const choosePlace = useCallback((id: string) => setParams((before) => {
    const next = new URLSearchParams(before);
    next.set('at', id);
    return next;
  }, { preventScrollReset: true, replace: true }), [setParams]);
  const places = useMemo(() => placesOf([{ label: 'On the shore', items: gauges }, { label: 'At sea', items: buoysHere }, { label: 'Weather stations', items: stations }]), [gauges, buoysHere, stations]);
  const gauge = nearestTo(place, gauges, (g) => !live || g.id === chosen || g.latest.anomaly !== null);

  const readings = useMemo(() => (measure ? readingsAt(measured, measure.key, time) : []), [measured, measure, time]);
  const windiest = useMemo(() => strongest(stations, Date.now()), [stations]);
  const shownMeasure = measure ?? MEASURES[0]!;
  const weatherLive = weather.period.to === today;
  // The place itself may measure no visibility, or have gone silent: then the nearest that has something to say.
  const station = nearestTo(place, stations, (s) => measures(s, shownMeasure.key) && (!weatherLive || s.id === chosen || (reporting(s, Date.now()) && s.latest[shownMeasure.key] !== null)));
  const rows = useMemo(() => (measure && measured.length
    ? spread(measured, measure.key, ROWS, station?.id).map((s) => ({ id: s.id, name: s.name, values: along(clockOf(measured)!, s, measure.key) }))
    : [...gauges].reverse().map((g) => ({ id: g.id, name: g.name, values: g.anomaly }))), [measured, measure, gauges, station?.id]); // the API lists gauges south to north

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
  // The temperature map is what the coast opens with, when there is one.
  const [surfaceShown, setSurface] = useState<Surface>({ layer: 'sst-anomaly' });
  const months = layers.find((l) => l.id === 'sst-anomaly-monthly');
  const toLayer = useCallback((id: string, date?: string) => {
    if (date && !layers.find((l) => l.id === id)?.dates.includes(date)) return;
    setSurface({ layer: id, date });
    goTo('coast');
  }, [layers]);
  const toMonth = useCallback((date: string) => toLayer('sst-anomaly-monthly', date), [toLayer]);
  // A layer this area does not have gives way to the one the coast opens with.
  const surfaceHere = surfaceShown.layer && layers.length && !layers.some((l) => l.id === surfaceShown.layer) ? { layer: 'sst-anomaly' } : surfaceShown;
  const buoysLive = buoys.period.to === today;
  const buoy = nearestTo(place, buoysHere, (b) => b.id === chosen || (buoysLive ? b.latest.waveHeight !== null && Date.now() - Date.parse(b.newestDataAt) < 2 * DAY : b.waveHeight.some((v) => v !== null)));
  const toBuoy = useCallback((id: string) => { choosePlace(id); goTo('buoys'); }, [choosePlace]);
  const week = nearestTo(place, useMemo(() => (forecast?.items ?? []).filter((f) => inside(area, f)), [forecast, area]));
  const swell = nearestTo(place, useMemo(() => (waves?.items ?? []).filter((f) => inside(area, f)), [waves, area]));

  // The line whose water changed most between its newest crossing and the one it is set against.
  const changed = useMemo(() => lines.flatMap(({ line, all }) => {
    const later = all.at(-1);
    const earlier = later && earlierThan(all, later, against);
    const by = later && earlier ? warming(earlier, later, line.depthStep) : null;
    // Over years only like seasons are worth a sentence: October is warmer than December in any of them.
    if (by !== null && lengthOf(water.period) >= 365 && !(sameSeason(middle(later!), middle(earlier!)) && middle(later!) - middle(earlier!) > 300 * DAY)) return [];
    return by === null ? [] : [{ line, later: later!, earlier: earlier!, by }];
  }).sort((a, b) => Math.abs(b.by) - Math.abs(a.by))[0], [lines, against, water.period]);

  // One kind of warning at a time can stand on the map.
  const [warnedName, setWarned] = useState<string | null>(null);
  const warned = useMemo(() => {
    const group = warnings && warnedName ? grouped(warnings.items, area.box, Date.now()).find((g) => g.name === warnedName) : undefined;
    return group ? { name: group.name, zones: middles(group).filter((z) => inside(area, z)), all: middles(group).length } : null;
  }, [warnings, warnedName, area]);
  const toWarning = useCallback((name: string | null) => { setWarned(name); if (name) goTo('coast'); }, []);

  const presets = presetsFor(first, today);
  const waiting = tides.loading && !!tides.data;
  // What the headline rests on. On a phone it stands with the facts below the map, so that the map comes sooner.
  const basis = !live ? (over.reporting ? `Averaged ${when}, at ${over.reporting} tide gauges.` : `${when[0]!.toUpperCase()}${when.slice(1)}.`)
    : newest.data && now.state !== 'silent' ? `Averaged over the 24 hours to ${hour(now.newestAt)} Pacific, at ${now.reporting} tide gauges.${record ? '' : ' How rare that is, we can’t say yet: these records go back only a month.'}` : null;
  // Only the parts that are there are in the menu.
  const parts = [
    { id: 'coast', name: 'Map' },
    { ...NOW, name: live ? NOW.name : 'What was measured' },
    ...(place && (week || swell) ? [AHEAD] : []),
    ...((place && has('flood-days')) || has('sst-since-1981') ? [LONG] : []),
    ...(place && has('upwelling') ? [LIFE] : []),
    ...(!water.data || lines.length > 0 ? [BELOW] : []),
  ];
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
        {warnings && <Warnings panel={warnings} area={area} place={place} mapped={warned?.name ?? null} onMap={toWarning} />}
        <section className="now">
          <div className="now-head">
            {live ? (
              <>
                <h1>{newest.data ? headline(now, units, area) : newest.error ? `Ocean conditions along the ${area.coast} coast` : 'Reading the coast…'}</h1>
                {basis && <p>{basis}</p>}
              </>
            ) : (
              <>
                <h1>{headlineOver(over, units, area)}</h1>
                <p>{basis}</p>
              </>
            )}
          </div>
        </section>
        {tides.error && <div className="deck-note"><Loadable loading={false} error={tides.error}>{null}</Loadable></div>}
        {stations.length === 0 ? <div className="measure-bar"><UnitsSwitch /></div> : (
          <MeasureBar chosen={measure} onChoose={setMeasure}>
            <UnitsSwitch />
          </MeasureBar>
        )}
        <CoastView area={area} warned={warned} onUnwarn={() => setWarned(null)} ahead={areas.length > 1} gauges={gauges} gliders={shown} mooring={mooring} buoys={buoysHere} cameras={beachesHere} layers={layers} surface={surfaceHere} onSurface={setSurface}
          onBuoy={toBuoy} time={time} hourIndex={hourIndex} weather={measure && station ? { measure, readings, selected: station.id, onSelect: choosePlace } : null} selected={gauge?.id ?? ''} onSelect={choosePlace} onGlider={toGlider} />
        {clock && rows.length > 0 && (measure && measured.length ? (
          <CoastStrip rows={rows} clock={clock} color={measure.color} format={(v) => measure.format(units, v)} hourIndex={step} last={last} onHour={setStep}
            when={inWords(weather.period)} live={weatherLive} selected={station?.id ?? ''} onSelect={choosePlace} />
        ) : (
          <CoastStrip rows={rows} clock={clock} color={levelColor} format={units.formatDifference} hourIndex={step} last={last} onHour={setStep} when={when} live={live} selected={gauge?.id ?? ''} onSelect={choosePlace} />
        ))}
        {gauge && presets.length > 1 && <div id="timeline"><Timeline gauge={gauge} first={first} today={today} period={period} onPeriod={choose} /></div>}
        <ul className="now-facts">
          {basis && <li className="small-only">{live ? 'The headline: ' : ''}{live ? basis[0]!.toLowerCase() + basis.slice(1) : basis}</li>}
          {weatherLive && windiest && <li><b>{units.formatWind(windiest.gust)}</b> is the strongest wind now, at {windiest.station.name}.</li>}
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
        <div className="small-only units-below"><UnitsSwitch /></div>
      </div>

      <PageMenu parts={parts} groups={places} place={place} onPlace={choosePlace} />
      <div className="wrap panels">
        <Group {...NOW} name={live ? NOW.name : 'What was measured'}>
          {camerasHere.length > 0 && <Panel id="cameras" title="What the cameras see"><CameraPhotos cameras={camerasHere} place={place} /></Panel>}
          {station && place && (
            <Panel id="weather" title="Weather">
              <WeatherPanel stations={stations} station={station} place={place} measure={shownMeasure} when={inWords(weather.period)} live={weatherLive} time={measure ? time : undefined} onMeasure={setMeasure} />
            </Panel>
          )}
          {gauge && place && <GaugePanel gauges={gauges} gauge={gauge} hourIndex={hourIndex} when={when} today={today} place={place} />}
          {buoy && place && (
            <Panel id="buoys" title="Waves and water temperature">
              <BuoyPair buoys={buoysHere} buoy={buoy} when={inWords(buoys.period)} live={buoysLive} place={place} />
              {mooring && (
                <More id="chaba" label={<MooringLine mooring={mooring} />}>
                  <MooringYear mooring={mooring} live={chaba.period.to === today} when={inWords(chaba.period)} chosen={chaba.period.preset !== PRESETS[0]!.id && lengthOf(chaba.period) < 365 ? chaba.period : null} />
                </More>
              )}
            </Panel>
          )}
        </Group>
        {place && (week || swell) && (
          <Group {...AHEAD}>
            {week && <Panel id="week" title="Weather this week"><WeekAhead forecast={week} place={place} /></Panel>}
            {swell && <Panel id="swell" title="Waves for the next 16 days"><WavesAhead forecast={swell} place={place} /></Panel>}
          </Group>
        )}
        {((place && has('flood-days')) || has('sst-since-1981')) && (
          <Group {...LONG}>
            {place && has('flood-days') && <Panel id="floods" title="High tide flooding"><Later><FloodDays area={area} place={place} /></Later></Panel>}
            {has('sst-since-1981') && <Panel id="since-1981" title="How warm the sea has been since 1981"><Later><SeaSince area={area} onMonth={months && toMonth} /></Later></Panel>}
          </Group>
        )}
        {place && parts.includes(LIFE) && (
          <Group {...LIFE} name="Ecosystem response">
            <Later><Ecosystem area={area} place={place} layers={layers} onLayer={toLayer} /></Later>
          </Group>
        )}
        {parts.includes(BELOW) && (
          <Group {...BELOW}>
            <Panel id="gliders" title="From the coast to deep water">
              <Loadable loading={water.loading} error={water.error}>
                <GliderLines choices={choices} lineId={lineId} onLine={setLine} onPick={(id, choice) => setPicked((p) => ({ ...p, [id]: { ...p[id], ...choice } }))} />
              </Loadable>
            </Panel>
          </Group>
        )}
      </div>
    </>
  );
}

export function Panel({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return <section className="panel" id={id}><h3>{title}</h3>{children}</section>;
}

/** One question the page answers, and the panels that do. */
function Group({ id, name, children }: Part & { children: ReactNode }) {
  return <section className="group" id={id} aria-labelledby={`${id}-name`}><h2 id={`${id}-name`}>{name}</h2>{children}</section>;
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

/** What is asked for again while the page is open. null: there is none, or it could not be read yet. */
function useNow<T>(path: string, able: boolean, turn: number): T | null {
  const [data, set] = useState<T | null>(null);
  useEffect(() => {
    if (!able) return;
    let here = true;
    api.get<T>(path).then((found) => here && set(found), () => {}); // the last answer stays, and says how old it is
    return () => { here = false; };
  }, [path, able, turn]);
  return data;
}

/** The newest hour in which most places have reported. */
function lastHour(lists: (number | null)[][]): number {
  const hours = lists[0]?.length ?? 0;
  for (let i = hours - 1; i >= 0; i--) if (lists.filter((values) => values[i] != null).length > lists.length / 2) return i;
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
