import type { TideGauge } from '@nanoos/shared';
import { average, DAY, HOUR } from '../analysis';
import { LineChart } from '../charts/LineChart';
import { Panel } from '../pages/Home';
import { day, hour, useUnits } from '../units';

const NEAR = 36; // hours either side of the chosen time

export function GaugePanel({ gauges, gauge, hourIndex, onSelect }: { gauges: TideGauge[]; gauge: TideGauge; hourIndex: number; onSelect: (id: string) => void }) {
  const units = useUnits();
  const start = Date.parse(gauge.startAt);
  const now = start + hourIndex * HOUR;
  const from = Math.min(Math.max(hourIndex - NEAR, 0), gauge.observed.length - 2 * NEAR);
  const [observed, predicted, gap] = [gauge.observed[hourIndex] ?? null, gauge.predicted[hourIndex] ?? null, gauge.anomaly[hourIndex] ?? null];
  const mean = average(gauge.anomaly);
  const days = (first: number, last: number, every: number) => {
    const ticks: { at: number; text: string }[] = [];
    for (let at = Math.floor(first / DAY) * DAY + 20 * HOUR; at <= last; at += every * DAY) ticks.push({ at, text: day(at) });
    return ticks;
  };
  const wide = [-6, -4, -2, 0, 2, 4, 6, 8];
  const tideTicks = units.system === 'us' ? wide.map((ft) => ft / 3.28084) : [-2, -1, 0, 1, 2, 3];

  return (
    <Panel id="gauge" title="Water level, gauge by gauge">
      <div className="picker">
        <label>Tide gauge
          <select value={gauge.id} onChange={(e) => onSelect(e.target.value)}>
            {[...gauges].reverse().map((g) => <option key={g.id} value={g.id}>{g.name}, {g.state}</option>)}
          </select>
        </label>
        <p className="reading">
          {gap === null ? <b>No reading</b> : <><b>{units.formatLevel(Math.abs(gap))} {gap < 0 ? 'below' : 'above'}</b> the predicted tide</>}
          <span>{hour(now)} Pacific{observed !== null && predicted !== null && <>. Water at {units.formatLevel(observed)}, predicted {units.formatLevel(predicted)}, from mean sea level.</>}</span>
        </p>
      </div>
      <div className="pair">
        <figure>
          <figcaption><h3>Three days around that time</h3><p>What the gauge measured, and the tide NOAA predicted.</p></figcaption>
          <LineChart label={`Measured and predicted water level at ${gauge.name}`} start={start + from * HOUR} step={HOUR} marker={now}
            lines={[
              { name: 'Measured', color: 'var(--nanoos-crimson)', values: gauge.observed.slice(from, from + 2 * NEAR + 1) },
              { name: 'Predicted', color: '#5b7486', dashed: true, values: gauge.predicted.slice(from, from + 2 * NEAR + 1) },
            ]}
            ticks={days(start + from * HOUR, start + (from + 2 * NEAR) * HOUR, 1)} yTicks={tideTicks}
            formatTick={units.formatWholeLevel} formatValue={units.formatLevel} formatTime={hour} />
        </figure>
        <figure>
          <figcaption><h3>Thirty days of difference</h3><p>Measured minus predicted.{mean !== null && ` It averaged ${units.formatDifference(mean)}.`}</p></figcaption>
          <LineChart label={`Difference from the predicted tide at ${gauge.name} over 30 days`} start={start} step={HOUR} marker={now} fill height={245}
            lines={[{ name: 'Difference', color: 'var(--nanoos-crimson)', values: gauge.anomaly }]}
            ticks={days(start, start + 30 * DAY, 7)} yTicks={units.levelTicks} include={[0]}
            formatTick={units.formatWholeLevel} formatValue={units.formatDifference} formatTime={hour} />
        </figure>
      </div>
      <details>
        <summary>All {gauges.length} gauges as a table</summary>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Gauge</th><th>Newest reading</th><th>Difference then</th><th>30-day average</th><th>30-day highest</th></tr></thead>
            <tbody>
              {[...gauges].reverse().map((g) => {
                const mean = average(g.anomaly);
                const top = Math.max(...g.anomaly.filter((v) => v !== null));
                return (
                  <tr key={g.id}>
                    <td data-label="Gauge">{g.name}, {g.state}</td>
                    <td data-label="Newest">{hour(g.newestDataAt)}</td>
                    <td data-label="Then">{g.latest.anomaly == null ? '' : units.formatDifference(g.latest.anomaly)}</td>
                    <td data-label="Average">{mean === null ? '' : units.formatDifference(mean)}</td>
                    <td data-label="Highest">{Number.isFinite(top) ? `${units.formatDifference(top)}, ${day(start + g.anomaly.indexOf(top) * HOUR)}` : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
      <p className="source">
        <b>Newest reading {hour(gauge.newestDataAt)} Pacific.</b> <a href={`https://tidesandcurrents.noaa.gov/stationhome.html?id=${gauge.id}`}>NOAA station {gauge.id}</a>, preliminary
        6-minute readings averaged by the hour, collected once a day. The prediction covers the tide only, so wind, air pressure,
        waves, warm water and long-term sea level rise all show up as difference.
      </p>
    </Panel>
  );
}
