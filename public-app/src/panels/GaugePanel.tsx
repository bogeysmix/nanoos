import { useEffect, useState } from 'react';
import type { TideGauge } from '@nanoos/shared';
import { average, daily, DAY, highest, HOUR, timeAt } from '../analysis';
import { More } from '../More';
import { LineChart } from '../charts/LineChart';
import { Panel } from '../pages/Home';
import { dayNumber, hoursPath } from '../period';
import { dateMarks, day, hour, shortDay, useUnits } from '../units';
import type { Spot } from '../place';
import { once } from '../usePeriod';
import { Whose } from './Whose';

const NEAR = 36; // hours either side of the chosen time

export function GaugePanel({ gauges, gauge, hourIndex, when, today, place }: { gauges: TideGauge[]; gauge: TideGauge; hourIndex: number; /** The period, in words. */ when: string; today: number; place: Spot }) {
  const units = useUnits();
  const byDay = daily(gauge);
  const start = timeAt(gauge, 0);
  const now = timeAt(gauge, hourIndex);
  const end = timeAt(gauge, gauge.anomaly.length - 1);
  const high = gauge.anomalyMax?.[hourIndex] ?? null;
  // The tide itself only shows by the hour. A long period has a value a day, so the hours around the chosen day are asked for.
  const hours = useHoursAround(gauge, now, today);
  const near = byDay ? hours : gauge;
  const at = byDay ? NEAR : hourIndex;
  const from = near ? Math.max(Math.min(at - NEAR, near.observed.length - 2 * NEAR - 1), 0) : 0;
  const nearStart = near ? Date.parse(near.startAt) + from * HOUR : 0;
  const [observed, predicted, gap] = [gauge.observed[hourIndex] ?? null, gauge.predicted[hourIndex] ?? null, gauge.anomaly[hourIndex] ?? null];
  const mean = average(gauge.anomaly);
  const days = (first: number, last: number, every: number) => {
    const ticks: { at: number; text: string }[] = [];
    for (let at = Math.floor(first / DAY) * DAY + 20 * HOUR; at <= last; at += every * DAY) ticks.push({ at, text: shortDay(at) });
    return ticks;
  };
  const wide = [-6, -4, -2, 0, 2, 4, 6, 8];
  const tideTicks = units.system === 'us' ? wide.map((ft) => ft / 3.28084) : [-2, -1, 0, 1, 2, 3];

  return (
    <Panel id="gauge" title="Water level">
      <div className="picker">
        <Whose kind="Tide gauge" item={gauge} place={place} />
        <p className="reading">
          {gap === null ? <b>No reading</b> : <><b>{units.formatLevel(Math.abs(gap))} {gap < 0 ? 'below' : 'above'}</b> the predicted tide{byDay && ', on average that day'}</>}
          <span>{byDay ? <>{day(now)}{high !== null && <>. At its highest, {units.formatDifference(high)}.</>}</> : <>{hour(now)} Pacific</>}{!byDay && observed !== null && predicted !== null && <>. Water at {units.formatLevel(observed)}, predicted {units.formatLevel(predicted)}, from mean sea level.</>}</span>
        </p>
      </div>
      <figure className="alone">
        <figcaption><h4>The difference {when}</h4><p>Measured minus predicted.{mean !== null && ` It averaged ${units.formatDifference(mean)}.`}</p></figcaption>
        <LineChart label={`Difference from the predicted tide at ${gauge.name} ${when}`} start={start} step={(end - start) / Math.max(gauge.anomaly.length - 1, 1)} marker={now} fill={!byDay} height={245}
          lines={byDay && gauge.anomalyMax
            ? [{ name: 'Highest that day', color: '#e2a3ae', values: gauge.anomalyMax }, { name: 'Average of the day', color: 'var(--nanoos-crimson)', values: gauge.anomaly }]
            : [{ name: 'Difference', color: 'var(--nanoos-crimson)', values: gauge.anomaly }]}
          ticks={dateMarks(start, end, 5)} yTicks={units.levelTicks} include={[0]}
          formatTick={units.formatWholeLevel} formatValue={units.formatDifference} formatTime={byDay ? day : hour} />
      </figure>
      <More label={`The tide by the hour, all ${gauges.length} gauges, and where this comes from`}>
        <figure className="alone">
          <figcaption><h4>Three days around that time</h4><p>What the gauge measured, and the tide NOAA predicted.</p></figcaption>
          {near ? (
            <LineChart label={`Measured and predicted water level at ${gauge.name}`} start={nearStart} step={HOUR} marker={byDay ? undefined : now}
              lines={[
                { name: 'Measured', color: 'var(--nanoos-crimson)', values: near.observed.slice(from, from + 2 * NEAR + 1) },
                { name: 'Predicted', color: '#5b7486', dashed: true, values: near.predicted.slice(from, from + 2 * NEAR + 1) },
              ]}
              ticks={days(nearStart, nearStart + 2 * NEAR * HOUR, 1)} yTicks={tideTicks}
              formatTick={units.formatWholeLevel} formatValue={units.formatLevel} formatTime={hour} />
          ) : <p className="empty">Reading the hours around {day(now)}…</p>}
        </figure>
        <p className="source">
          <b>Newest reading {hour(gauge.newestDataAt)} Pacific.</b> <a href={`https://tidesandcurrents.noaa.gov/stationhome.html?id=${gauge.id}`}>NOAA station {gauge.id}</a>, preliminary
          6-minute readings averaged by the hour, collected every 6 hours. The prediction covers the tide only, so wind, air pressure,
          waves, warm water, a river in flood and long-term sea level rise all show up as difference.{byDay && ' Over a period this long the days run on UTC, from 4 PM Pacific (5 PM in summer) the day before.'}
        </p>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Gauge</th><th>Newest reading</th><th>Difference then</th><th>Average {when}</th><th>Highest</th></tr></thead>
            <tbody>
              {[...gauges].reverse().map((g) => {
                const mean = average(g.anomaly);
                const top = highest(g, g.anomaly, g.anomalyMax);
                return (
                  <tr key={g.id}>
                    <td data-label="Gauge">{g.name}, {g.state}</td>
                    <td data-label="Newest">{hour(g.newestDataAt)}</td>
                    <td data-label="Then">{g.latest.anomaly == null ? '' : units.formatDifference(g.latest.anomaly)}</td>
                    <td data-label="Average">{mean === null ? '' : units.formatDifference(mean)}</td>
                    <td data-label="Highest">{top ? `${units.formatDifference(top.value)}, ${day(top.at)}` : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </More>
    </Panel>
  );
}

/** Three days by the hour around a day of a long period, once the slider rests on it. */
function useHoursAround(gauge: TideGauge, at: number, today: number): TideGauge | null {
  const [found, set] = useState<{ path: string; hours: TideGauge } | null>(null);
  const path = daily(gauge) ? hoursPath(gauge.id, dayNumber(at), today) : '';
  useEffect(() => {
    if (!path) return;
    let current = true;
    const timer = setTimeout(() => once<TideGauge>(path).then((hours) => current && set({ path, hours }), () => {}), 300);
    return () => { current = false; clearTimeout(timer); };
  }, [path]);
  return found?.path === path ? found.hours : null;
}
