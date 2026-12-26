import type { ForecastPanel, WaveForecastPanel } from '@nanoos/shared';
import { average, DAY, highest, HOUR } from '../analysis';
import { LineChart } from '../charts/LineChart';
import type { Spot } from '../place';
import { dateMarks, hour, useUnits, weekday } from '../units';
import { compass, days } from '../weather';
import { Whose } from './Whose';

/** The Weather Service's week at one tide gauge. */
export function WeekAhead({ forecast, place }: { forecast: ForecastPanel['items'][number]; place: Spot }) {
  const units = useUnits();
  return (
    <>
      <Whose kind="On land at" item={forecast} place={place} />
      <div className="alone">
        <ol className="week">
          {days(forecast).slice(0, 7).map((d) => (
            <li key={d.at}>
              <b>{d.high === null ? 'Tonight' : weekday(d.at)}</b>
              <span>{d.summary}</span>
              <span>{[d.high, d.low].filter((t) => t !== null).map((t) => `${Math.round(units.temperature(t))}°`).join(' / ')}</span>
              <span>{d.wind !== null && units.formatWind(d.wind)}</span>
              <span>{d.rain !== null && `${Math.round(d.rain)}% rain`}</span>
            </li>
          ))}
        </ol>
      </div>
      <p className="source"><b>Issued {hour(forecast.issuedAt)} Pacific</b> by the <a href="https://www.weather.gov">National Weather Service</a>, for the land beside the tide gauge.</p>
    </>
  );
}

/** NOAA's wave forecast at one buoy, hour by hour. */
export function WavesAhead({ forecast, place }: { forecast: WaveForecastPanel['items'][number]; place: Spot }) {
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
    <>
      <Whose kind="Buoy" item={forecast} place={place} />
      <figure className="alone">
      <figcaption>
        <h4>Wave height, hour by hour</h4>
        <p>
          The highest in this forecast is {units.formatWave(top.value)}, on {hour(top.at)}{from !== null && `, from the ${compass(from)}`}{period !== null && `, ${Math.round(period)} seconds apart`}.
          Issued {hour(forecast.issuedAt)} by <a href="https://polar.ncep.noaa.gov/waves/">NOAA’s wave model</a>.
        </p>
      </figcaption>
      <LineChart label={`Forecast wave height at ${forecast.name}`} start={start} step={HOUR} ticks={dateMarks(start, end, 7)} yTicks={units.waveTicks} include={[0]}
        shade={end - start > 8 * DAY ? { from: start + 7 * DAY, to: end, text: 'Much less certain' } : undefined}
        lines={[{ name: 'Forecast wave height', color: '#46408f', values }]} formatTick={units.formatWave} formatValue={units.formatWave} formatTime={hour} />
      </figure>
    </>
  );
}
