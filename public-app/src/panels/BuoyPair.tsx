import type { Buoy } from '@nanoos/shared';
import { average, daily, DAY, highest, timeAt } from '../analysis';
import { LineChart } from '../charts/LineChart';
import { dateMarks, day, dayAndYear, hour, useUnits } from '../units';

const peakOf = (b: Buoy) => highest(b, b.waveHeight, b.waveHeightMax);
const NDBC = /^\d{5}$/;

export function BuoyPair({ buoys, when, live, chosen, onChoose }: { buoys: Buoy[]; /** The period, in words, and whether it ends now. */ when: string; live: boolean; chosen: string | null; onChoose: (id: string) => void }) {
  const units = useUnits();
  const sorted = [...buoys].sort((a, b) => b.lat - a.lat);
  // Opens on the buoy that met the highest waves, among those reporting both.
  const roughest = [...buoys].filter((b) => average(b.temperature) !== null).sort((a, b) => (peakOf(b)?.value ?? 0) - (peakOf(a)?.value ?? 0))[0];
  const buoy = buoys.find((b) => b.id === chosen) ?? roughest ?? buoys[0]!;
  const byDay = daily(buoy);
  const start = timeAt(buoy, 0);
  const end = timeAt(buoy, buoy.waveHeight.length - 1);
  const silent = end - Date.parse(buoy.newestDataAt) > 2 * DAY;
  const ticks = dateMarks(start, end, 5);
  const peak = peakOf(buoy);
  const chart = (values: (number | null)[], highs: (number | null)[] | null | undefined, name: string, color: string, yTicks: number[], format: (v: number) => string, tick: (v: number) => string, include: number[]) =>
    average(values) === null ? <p className="empty">No good reading {when}.</p> : (
      <LineChart label={`${name} at ${buoy.name} ${when}`} start={start} step={(end - start) / Math.max(values.length - 1, 1)} ticks={ticks} yTicks={yTicks} include={include}
        lines={highs ? [{ name: 'Highest that day', color: '#8fbdd3', values: highs }, { name: 'Average of the day', color, values }] : [{ name, color, values }]} formatTick={tick} formatValue={format} formatTime={byDay ? day : hour} />
    );
  const warm = buoy.temperature.filter((v) => v !== null);
  const { temperature, waveHeight } = buoy.latest;

  return (
    <>
      <div className="picker">
        <label>Buoy
          <select value={buoy.id} onChange={(e) => onChoose(e.target.value)}>
            {sorted.map((b) => <option key={b.id} value={b.id}>{b.name}, {b.state}</option>)}
          </select>
        </label>
        <p className="reading">
          {live ? <><b>{waveHeight === null ? 'No wave reading' : `${units.formatWave(waveHeight)} waves`}</b>{temperature !== null && <> in {units.formatTemperature(temperature)} water</>}
          <span>{silent ? 'The last reading before it went silent, ' : ''}{hour(buoy.newestDataAt)} Pacific.{peak && ` The highest ${when} was ${units.formatWave(peak.value)}, on ${day(peak.at)}.`}</span></> : <><b>{peak ? `${units.formatWave(peak.value)} waves` : 'No wave reading'}</b>{peak && ' at the highest'}
            <span>{when[0]!.toUpperCase() + when.slice(1)}{peak && `, reached on ${day(peak.at)}`}.</span></>}
        </p>
      </div>
      <div className="pair">
        <figure>
          <figcaption><h3>Wave height</h3><p>The average of the highest third of waves. Single waves can be about twice as high.</p></figcaption>
          {chart(buoy.waveHeight, byDay ? buoy.waveHeightMax : null, 'Wave height', '#006a94', units.waveTicks, units.formatWave, units.formatWave, [0])}
        </figure>
        <figure>
          <figcaption><h3>Water temperature</h3><p>Measured at the surface, by the buoy itself.</p></figcaption>
          {chart(buoy.temperature, null, 'Water temperature', '#a62c47', units.ticksAcross(Math.min(...warm), Math.max(...warm)), units.formatTemperature, (v) => `${Math.round(units.temperature(v) * 10) / 10} ${units.temperatureUnit}`, [])}
        </figure>
      </div>
      <details>
        <summary>All {buoys.length} buoys as a table</summary>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Buoy</th><th>Newest reading</th><th>Waves then</th><th>Water then</th><th>Highest waves {when}</th></tr></thead>
            <tbody>
              {sorted.map((b) => {
                const top = peakOf(b);
                return (
                  <tr key={b.id}>
                    <td data-label="Buoy">{b.name}, {b.state}</td>
                    <td data-label="Newest">{hour(b.newestDataAt)}</td>
                    <td data-label="Waves">{b.latest.waveHeight === null ? 'No data' : units.formatWave(b.latest.waveHeight)}</td>
                    <td data-label="Water">{b.latest.temperature === null ? 'No data' : units.formatTemperature(b.latest.temperature)}</td>
                    <td data-label="Highest">{top === null ? 'No data' : `${units.formatWave(top.value)}, ${day(top.at)}`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
      <p className="source">
        <b>Newest reading {dayAndYear(buoy.newestDataAt)}.</b> {NDBC.test(buoy.id) ? <a href={`https://www.ndbc.noaa.gov/station_page.php?station=${buoy.id}`}>Buoy {buoy.id}</a> : buoy.name}, from
        NOAA’s National Data Buoy Center and the Coastal Data Information Program, hourly averages, collected once a day.
      </p>
    </>
  );
}
