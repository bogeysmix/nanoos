import type { Buoy, WaveForecastPanel } from '@nanoos/shared';
import { average, daily, DAY, highest, HOUR, timeAt } from '../analysis';
import { LineChart } from '../charts/LineChart';
import { dateMarks, day, dayAndYear, hour, useUnits } from '../units';
import { compass } from '../weather';

const peakOf = (b: Buoy) => highest(b, b.waveHeight, b.waveHeightMax);
const NDBC = /^\d{5}$/;

export function BuoyPair({ buoys, forecast, when, live, chosen, onChoose }: { buoys: Buoy[]; forecast: WaveForecastPanel | null; /** The period, in words, and whether it ends now. */ when: string; live: boolean; chosen: string | null; onChoose: (id: string) => void }) {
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
  const ahead = live ? forecast?.items.find((f) => f.id === buoy.id) : undefined;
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
      {ahead && <Ahead forecast={ahead} />}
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
        NOAA’s National Data Buoy Center and the Coastal Data Information Program, hourly averages, collected every 20 minutes.
      </p>
    </>
  );
}

/** NOAA's wave forecast at one buoy, hour by hour. */
function Ahead({ forecast }: { forecast: WaveForecastPanel['items'][number] }) {
  const units = useUnits();
  // The forecast begins when it was issued: what has passed since is left out.
  const passed = Math.max(Math.floor((Date.now() - Date.parse(forecast.startAt)) / HOUR), 0);
  const start = Date.parse(forecast.startAt) + passed * HOUR;
  const values = forecast.waveHeight.slice(passed);
  if (average(values) === null) return null;
  const end = start + (values.length - 1) * HOUR;
  const top = highest({ startAt: new Date(start).toISOString() }, values)!;
  const i = passed + Math.round((top.at - start) / HOUR);
  const [period, from] = [forecast.wavePeriod[i] ?? null, forecast.waveDirection[i] ?? null];
  return (
    <figure className="alone">
      <figcaption>
        <h3>The waves ahead at {forecast.name}</h3>
        <p>
          The highest in this forecast is {units.formatWave(top.value)}, on {hour(top.at)}{from !== null && `, from the ${compass(from)}`}{period !== null && `, ${Math.round(period)} seconds apart`}.
          Issued {hour(forecast.issuedAt)} by <a href="https://polar.ncep.noaa.gov/waves/">NOAA’s wave model</a>.
        </p>
      </figcaption>
      <LineChart label={`Forecast wave height at ${forecast.name}`} start={start} step={HOUR} ticks={dateMarks(start, end, 7)} yTicks={units.waveTicks} include={[0]}
        shade={end - start > 8 * DAY ? { from: start + 7 * DAY, to: end, text: 'Much less certain' } : undefined}
        lines={[{ name: 'Forecast wave height', color: '#46408f', values }]} formatTick={units.formatWave} formatValue={units.formatWave} formatTime={hour} />
    </figure>
  );
}
