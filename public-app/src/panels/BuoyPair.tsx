import type { Buoy } from '@nanoos/shared';
import { average, DAY, HOUR } from '../analysis';
import { LineChart } from '../charts/LineChart';
import { day, dayAndYear, hour, useUnits } from '../units';

const peakOf = (values: (number | null)[]) => values.reduce<number | null>((a, b) => (b !== null && (a === null || b > a) ? b : a), null);
const NDBC = /^\d{5}$/;

export function BuoyPair({ buoys, chosen, onChoose }: { buoys: Buoy[]; chosen: string | null; onChoose: (id: string) => void }) {
  const units = useUnits();
  const sorted = [...buoys].sort((a, b) => b.lat - a.lat);
  // Opens on the buoy that met the highest waves, among those reporting both.
  const roughest = [...buoys].filter((b) => average(b.temperature) !== null).sort((a, b) => (peakOf(b.waveHeight) ?? 0) - (peakOf(a.waveHeight) ?? 0))[0];
  const buoy = buoys.find((b) => b.id === chosen) ?? roughest ?? buoys[0]!;
  const start = Date.parse(buoy.startAt);
  const end = start + (buoy.waveHeight.length - 1) * HOUR;
  const silent = end - Date.parse(buoy.newestDataAt) > 2 * DAY;
  const ticks: { at: number; text: string }[] = [];
  for (let at = Math.floor(start / DAY) * DAY + 20 * HOUR; at <= end; at += 7 * DAY) ticks.push({ at, text: day(at) });
  const peak = peakOf(buoy.waveHeight);
  const chart = (values: (number | null)[], name: string, color: string, yTicks: number[], format: (v: number) => string, tick: (v: number) => string, include: number[]) =>
    average(values) === null ? <p className="empty">No good reading in the past 30 days.</p> : (
      <LineChart label={`${name} at ${buoy.name} over 30 days`} start={start} step={HOUR} ticks={ticks} yTicks={yTicks} include={include}
        lines={[{ name, color, values }]} formatTick={tick} formatValue={format} formatTime={hour} />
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
          <b>{waveHeight === null ? 'No wave reading' : `${units.formatWave(waveHeight)} waves`}</b>{temperature !== null && <> in {units.formatTemperature(temperature)} water</>}
          <span>{silent ? 'The last reading before it went silent, ' : ''}{hour(buoy.newestDataAt)} Pacific.{peak !== null && ` The highest in the past 30 days was ${units.formatWave(peak)}.`}</span>
        </p>
      </div>
      <div className="pair">
        <figure>
          <figcaption><h3>Wave height</h3><p>The average of the highest third of waves. Single waves can be about twice as high.</p></figcaption>
          {chart(buoy.waveHeight, 'Wave height', '#006a94', units.waveTicks, units.formatWave, units.formatWave, [0])}
        </figure>
        <figure>
          <figcaption><h3>Water temperature</h3><p>Measured at the surface, by the buoy itself.</p></figcaption>
          {chart(buoy.temperature, 'Water temperature', '#a62c47', units.ticksAcross(Math.min(...warm), Math.max(...warm)), units.formatTemperature, (v) => `${Math.round(units.temperature(v) * 10) / 10} ${units.temperatureUnit}`, [])}
        </figure>
      </div>
      <details>
        <summary>All {buoys.length} buoys as a table</summary>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Buoy</th><th>Newest reading</th><th>Waves then</th><th>Water then</th><th>30-day highest waves</th></tr></thead>
            <tbody>
              {sorted.map((b) => {
                const top = peakOf(b.waveHeight);
                return (
                  <tr key={b.id}>
                    <td data-label="Buoy">{b.name}, {b.state}</td>
                    <td data-label="Newest">{hour(b.newestDataAt)}</td>
                    <td data-label="Waves">{b.latest.waveHeight === null ? 'No data' : units.formatWave(b.latest.waveHeight)}</td>
                    <td data-label="Water">{b.latest.temperature === null ? 'No data' : units.formatTemperature(b.latest.temperature)}</td>
                    <td data-label="Highest">{top === null ? 'No data' : `${units.formatWave(top)}, ${day(Date.parse(b.startAt) + b.waveHeight.indexOf(top) * HOUR)}`}</td>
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
