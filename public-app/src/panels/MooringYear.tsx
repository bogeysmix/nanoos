import type { Mooring } from '@nanoos/shared';
import { average, daily, DAY, timeAt } from '../analysis';
import { LineChart } from '../charts/LineChart';
import { noonOf, type Period } from '../period';
import { dateMarks, day, dayAndYear, hour, monthAndYear, useUnits } from '../units';

/** The mooring in one line, for what opens its chart. */
export function MooringLine({ mooring }: { mooring: Mooring }) {
  const units = useUnits();
  return <>Cha’Ba mooring off La Push: {units.formatTemperature(mooring.latest.temperature)} at its last good reading, {day(mooring.newestDataAt)}</>;
}

/** At least a year, so that the season shows. `chosen` marks a shorter period in it. */
export function MooringYear({ mooring, live, when, chosen }: { mooring: Mooring; live: boolean; when: string; chosen: Period | null }) {
  const units = useUnits();
  const byDay = daily(mooring);
  const start = timeAt(mooring, 0);
  const newest = Date.parse(mooring.newestDataAt);
  const end = timeAt(mooring, mooring.temperature.length - 1);
  const silent = live && end - newest > 2 * DAY;

  const mean = average(mooring.temperature.filter((_, i) => !chosen || (timeAt(mooring, i) >= noonOf(chosen.from) - DAY / 2 && timeAt(mooring, i) < noonOf(chosen.to) + DAY / 2)));
  const months = new Map<string, (number | null)[]>();
  mooring.temperature.forEach((value, i) => {
    const key = monthAndYear(timeAt(mooring, i));
    months.set(key, [...(months.get(key) ?? []), value]);
  });

  return (
    <>
      <p className="reading">
        {live ? <><b>{units.formatTemperature(mooring.latest.temperature)}</b> {silent ? 'at the last good reading' : 'at the newest reading'}
        <span>{hour(newest)} Pacific, {units.formatDepth(mooring.latest.depth)} down, off La Push.{silent && ' The mooring has sent no good surface temperature since.'}</span></> : <><b>{mean === null ? 'No good reading' : units.formatTemperature(mean)}</b>{mean !== null && ' on average'}
          <span>{when[0]!.toUpperCase() + when.slice(1)}, {units.formatDepth(mooring.latest.depth)} down, off La Push.</span></>}
      </p>
      <LineChart label="Surface temperature at the Cha'Ba mooring" start={start} step={(end - start) / Math.max(mooring.temperature.length - 1, 1)} height={260}
        lines={[{ name: 'Surface temperature', color: 'var(--nanoos-crimson)', values: mooring.temperature }]}
        shade={silent ? { from: newest, to: end, text: 'No data' } : undefined}
        chosen={chosen ? { from: noonOf(chosen.from), to: noonOf(chosen.to) } : undefined} ticks={dateMarks(start, end, 6)} yTicks={units.temperatureTicks}
        formatTick={(v) => `${Math.round(units.temperature(v))} ${units.temperatureUnit}`} formatValue={units.formatTemperature} formatTime={byDay ? day : hour} />
      {chosen && <p className="chart-under">The marked part is the period you chose. This chart never shows less than a year, so that the season can be seen.</p>}
      <p className="source">
        <b>Newest good reading {dayAndYear(mooring.newestDataAt)}.</b> Cha’Ba mooring, University of Washington, <a href="https://nwem.apl.uw.edu/erddap/tabledap/chaba_ctd_nrt.html">near-real-time data</a>,
        hourly averages of the readings that passed quality checks. Gaps are times without a good reading.
      </p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Month</th><th>Average</th><th>{byDay ? 'Days' : 'Hours'} with good data</th></tr></thead>
          <tbody>
            {[...months].map(([name, values]) => {
              const mean = average(values);
              return mean === null ? null : <tr key={name}><td data-label="Month">{name}</td><td data-label="Average">{units.formatTemperature(mean)}</td><td data-label={byDay ? 'Days' : 'Hours'}>{values.filter((v) => v !== null).length} of {values.length}</td></tr>;
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
