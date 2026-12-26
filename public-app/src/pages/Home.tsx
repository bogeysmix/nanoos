import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Loadable, SectionList, useFetch, type GliderPanel, type MooringPanel, type Sections, type TideGaugePanel } from '@nanoos/shared';
import { coastNow, crossings, earlierThan, UPPER, warming } from '../analysis';
import { CoastView } from '../coast/CoastView';
import { CoastStrip } from '../charts/CoastStrip';
import { GaugePanel } from '../panels/GaugePanel';
import { GliderLines, type LineChoice } from '../panels/GliderLines';
import { MooringYear } from '../panels/MooringYear';
import { between, day, hour, UnitsProvider, UnitsSwitch, useUnits } from '../units';
import '../home.css';

export const Home = () => <UnitsProvider><Conditions /></UnitsProvider>;

function Conditions() {
  const units = useUnits();
  const tides = useFetch<TideGaugePanel>('/public/panels/tide-gauges');
  const water = useFetch<GliderPanel>('/public/panels/gliders');
  const chaba = useFetch<MooringPanel>('/public/panels/chaba-surface-temperature');
  const sections = useFetch<Sections>('/public/sections');

  const gauges = tides.data?.items ?? [];
  const mooring = chaba.data?.items[0];
  const now = useMemo(() => coastNow(gauges, Date.now()), [tides.data]);

  const [hourChosen, setHour] = useState<number | null>(null);
  const last = Math.max(lastHour(gauges), 0);
  const hourIndex = hourChosen ?? last;
  const [gaugeChosen, setGauge] = useState<string | null>(null);
  const highest = gauges.reduce<typeof gauges[number] | undefined>((a, b) => ((b.latest.anomaly ?? -9) > (a?.latest.anomaly ?? -9) ? b : a), undefined);
  const gauge = gauges.find((g) => g.id === gaugeChosen) ?? highest;

  const lines = useMemo(() => (water.data?.items ?? []).map((line) => ({ line, all: crossings(line) })), [water.data]);
  const [picked, setPicked] = useState<Record<string, LineChoice>>({});
  const [lineId, setLine] = useState('trinidad-head');
  const choices = useMemo(() => lines.map(({ line, all }) => {
    const later = all.find((c) => c.id === picked[line.id]?.later) ?? all.at(-1);
    const earlier = all.find((c) => c.id === picked[line.id]?.earlier) ?? (later && earlierThan(all, later));
    return { line, all, later, earlier };
  }), [lines, picked]);
  const shown = useMemo(() => choices.map(({ line, later }) => ({ line, crossing: later })), [choices]);
  const toGlider = useCallback((id: string) => {
    setLine(id);
    document.getElementById('gliders')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, []);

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
        <section className="now">
          <div className="now-head">
            <h1>{tides.data ? headline(now, units) : tides.error ? 'Coastal ocean conditions for Washington and Oregon' : 'Reading the coast…'}</h1>
            {tides.data && now.state !== 'silent' && <p>Averaged over the 24 hours to {hour(now.newestAt)} Pacific, at {now.reporting} tide gauges.</p>}
          </div>
          <ul className="now-facts">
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
            <li>How rare is this? That takes a long record at each place, which this page does not have yet.</li>
          </ul>
          <UnitsSwitch />
        </section>
        {tides.error && <div className="deck-note"><Loadable loading={false} error={tides.error}>{null}</Loadable></div>}
        <CoastView gauges={gauges} gliders={shown} mooring={mooring} hourIndex={hourIndex} selected={gauge?.id ?? ''} onSelect={setGauge} onGlider={toGlider} />
        {gauges.length > 0 && <CoastStrip gauges={gauges} hourIndex={hourIndex} last={last} onHour={setHour} selected={gauge?.id ?? ''} onSelect={setGauge} />}
      </div>

      <div className="wrap panels">
        {gauge && <GaugePanel gauges={gauges} gauge={gauge} hourIndex={hourIndex} onSelect={setGauge} />}
        <Panel id="gliders" title="Under the surface">
          <Loadable loading={water.loading} error={water.error}>
            <GliderLines choices={choices} lineId={lineId} onLine={setLine} onPick={(id, choice) => setPicked((p) => ({ ...p, [id]: { ...p[id], ...choice } }))} />
          </Loadable>
        </Panel>
        <Panel id="chaba" title="Surface temperature at the Cha’Ba mooring">
          <Loadable loading={chaba.loading} error={chaba.error}>{mooring && <MooringYear mooring={mooring} />}</Loadable>
        </Panel>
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

/** The newest hour in which most gauges have reported. */
function lastHour(gauges: TideGaugePanel['items']): number {
  const hours = gauges[0]?.anomaly.length ?? 0;
  for (let i = hours - 1; i >= 0; i--) if (gauges.filter((g) => g.anomaly[i] != null).length > gauges.length / 2) return i;
  return hours - 1;
}

function headline(now: ReturnType<typeof coastNow>, units: ReturnType<typeof useUnits>): string {
  switch (now.state) {
    case 'above': return `The sea is running ${units.levelRange(now.low, now.high)} above the predicted tide along the whole coast`;
    case 'below': return `The sea is running ${units.levelRange(-now.high, -now.low)} below the predicted tide along the whole coast`;
    case 'close': return 'The sea is close to the predicted tide along the whole coast';
    case 'mixed': return `The sea is above the predicted tide at ${now.above} of ${now.reporting} gauges along the coast`;
    case 'silent': return 'No tide gauge has reported in the past two days';
  }
}
