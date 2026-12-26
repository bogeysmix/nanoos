import type { Mooring } from '@nanoos/shared';
import { average, DAY, HOUR } from '../analysis';
import { LineChart } from '../charts/LineChart';
import { day, dayAndYear, hour, month, monthAndYear, useUnits } from '../units';

export function MooringYear({ mooring }: { mooring: Mooring }) {
  const units = useUnits();
  const start = Date.parse(mooring.startAt);
  const newest = Date.parse(mooring.newestDataAt);
  const end = start + (mooring.temperature.length - 1) * HOUR;
  const silent = end - newest > 2 * DAY;

  const months = new Map<string, (number | null)[]>();
  mooring.temperature.forEach((value, i) => {
    const key = monthAndYear(start + i * HOUR);
    months.set(key, [...(months.get(key) ?? []), value]);
  });
  const firsts: { at: number; text: string }[] = [];
  for (let at = start + 12 * HOUR; at < end; at += DAY) if (day(at).endsWith(' 1')) firsts.push({ at, text: month(at) });

  return (
    <>
      <p className="reading">
        <b>{units.formatTemperature(mooring.latest.temperature)}</b> {silent ? 'at the last good reading' : 'at the newest reading'}
        <span>{hour(newest)} Pacific, {units.formatDepth(mooring.latest.depth)} down, off La Push.{silent && ' The mooring has sent no good surface temperature since.'}</span>
      </p>
      <LineChart label="Surface temperature at the Cha'Ba mooring over the past year" start={start} step={HOUR} height={260}
        lines={[{ name: 'Surface temperature', color: 'var(--nanoos-crimson)', values: mooring.temperature }]}
        shade={silent ? { from: newest, to: end, text: 'No data' } : undefined}
        ticks={firsts.filter((_, i) => i % 2 === 0)} yTicks={units.temperatureTicks}
        formatTick={(v) => `${Math.round(units.temperature(v))} ${units.temperatureUnit}`} formatValue={units.formatTemperature} formatTime={hour} />
      <details>
        <summary>Monthly averages as a table</summary>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Month</th><th>Average</th><th>Hours with good data</th></tr></thead>
            <tbody>
              {[...months].map(([name, values]) => {
                const mean = average(values);
                return mean === null ? null : <tr key={name}><td data-label="Month">{name}</td><td data-label="Average">{units.formatTemperature(mean)}</td><td data-label="Hours">{values.filter((v) => v !== null).length} of {values.length}</td></tr>;
              })}
            </tbody>
          </table>
        </div>
      </details>
      <p className="source">
        <b>Newest good reading {dayAndYear(mooring.newestDataAt)}.</b> Cha’Ba mooring, University of Washington, <a href="https://nwem.apl.uw.edu/erddap/tabledap/chaba_ctd_nrt.html">near-real-time data</a>,
        hourly averages of the readings that passed quality checks. Gaps are times without a good reading.
      </p>
    </>
  );
}
