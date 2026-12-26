import type { ForecastPanel, WeatherStation } from '@nanoos/shared';
import { average, daily, HOUR, highest, timeAt } from '../analysis';
import { LineChart } from '../charts/LineChart';
import { MeasureSwitch } from '../coast/MeasureBar';
import { dateMarks, day, dayAndYear, hour, useUnits, weekday } from '../units';
import { compass, days, measures, nearest, type Measure } from '../weather';

interface Props {
  stations: WeatherStation[];
  station: WeatherStation;
  forecast: ForecastPanel | null;
  measure: Measure;
  /** The period, in words, and whether it ends now. */
  when: string;
  live: boolean;
  /** The moment on the slider, while the slider is about the weather. */
  time: number | undefined;
  onChoose: (id: string) => void;
  onMeasure: (measure: Measure | null) => void;
}

export function WeatherPanel({ stations, station, forecast, measure, when, live, time, onChoose, onMeasure }: Props) {
  const units = useUnits();
  const sorted = [...stations].sort((a, b) => b.lat - a.lat);
  const byDay = daily(station);
  const values = station[measure.key];
  const [start, end] = [timeAt(station, 0), timeAt(station, values.length - 1)];
  const known = values.filter((v) => v !== null);
  const [low, high] = [Math.min(...known), Math.max(...known)];
  const wind = measure.key === 'windSpeed';
  const gusts = byDay ? station.windGustMax : station.windGust;
  const peak = wind ? highest(station, station.windGust, station.windGustMax) : null;
  const { latest } = station;
  const silent = Date.now() - Date.parse(station.newestDataAt) > 6 * HOUR;
  const windNow = latest.windSpeed === null ? null : `${units.formatWindFully(latest.windSpeed)}${latest.windDirection === null || latest.windSpeed < 0.5 ? '' : ` from the ${compass(latest.windDirection)}`}`;
  const others = [
    !wind && windNow && `Wind ${windNow}`,
    latest.windGust !== null && `gusts of ${units.formatWind(latest.windGust)}`,
    measure.key !== 'airTemperature' && latest.airTemperature !== null && `air at ${units.formatTemperature(latest.airTemperature)}`,
    measure.key !== 'pressure' && latest.pressure !== null && `pressure ${units.formatPressure(latest.pressure)}`,
    measure.key !== 'visibility' && latest.visibility !== null && `visibility ${units.formatVisibility(latest.visibility)}`,
  ].filter(Boolean).join(', ');
  const now = latest[measure.key];
  const near = live && forecast ? nearest(forecast.items, station) : undefined;

  return (
    <>
      <MeasureSwitch chosen={measure} onChoose={onMeasure} label="What the weather charts show" />
      <div className="picker">
        <label>Weather station
          <select value={station.id} onChange={(e) => onChoose(e.target.value)}>
            {sorted.map((s) => <option key={s.id} value={s.id}>{s.name}, {s.state}</option>)}
          </select>
        </label>
        <p className="reading">
          {live ? (
            <>
              <b>{now === null ? `No ${measure.name.toLowerCase()} reading` : wind ? windNow : measure.format(units, now)}</b>
              <span>{silent && 'The last reading before it went silent, '}{hour(station.newestDataAt)} Pacific.{others && ` ${others[0]!.toUpperCase()}${others.slice(1)}.`}</span>
            </>
          ) : (
            <>
              <b>{!known.length ? 'No reading' : `${measure.format(units, low)} to ${measure.format(units, high)}`}</b>
              <span>{when[0]!.toUpperCase() + when.slice(1)}{byDay && ', by daily averages'}.</span>
            </>
          )}
        </p>
      </div>
      <div className={near ? 'pair pair-wide' : 'solo'}>
        <figure>
          <figcaption>
            <h3>{measure.name} {when}</h3>
            <p>{measure.about}{peak && ` The strongest was ${units.formatWind(peak.value)}, on ${day(peak.at)}.`}</p>
          </figcaption>
          {!known.length ? <p className="empty">{station.name} has no {measure.name.toLowerCase()} readings {when}.</p> : (
            <LineChart label={`${measure.name} at ${station.name} ${when}`} start={start} step={(end - start) / Math.max(values.length - 1, 1)} height={260} marker={time}
              lines={wind && gusts && average(gusts) !== null
                ? [{ name: byDay ? 'Strongest gust that day' : 'Strongest gust', color: '#9fcbb4', values: gusts }, { name: 'Average', color: measure.line, values }]
                : [{ name: measure.name, color: measure.line, values }]}
              ticks={dateMarks(start, end, 6)} yTicks={measure.ticks(units, low, high)} include={wind || measure.key === 'visibility' ? [0] : []}
              formatTick={(v) => (measure.key === 'pressure' ? String(v) : measure.format(units, v))} formatValue={(v) => (wind ? units.formatWindFully(v) : measure.format(units, v))} formatTime={byDay ? day : hour} />
          )}
        </figure>
        {near && (
          <figure>
            <figcaption><h3>The week ahead at {near.name}</h3><p>The National Weather Service’s forecast for the land beside the nearest tide gauge.</p></figcaption>
            <ol className="week">
              {days(near).slice(0, 7).map((d) => (
                <li key={d.at}>
                  <b>{d.high === null ? 'Tonight' : weekday(d.at)}</b>
                  <span>{d.summary}</span>
                  <span>{[d.high, d.low].filter((t) => t !== null).map((t) => `${Math.round(units.temperature(t))}°`).join(' / ')}</span>
                  <span>{d.wind !== null && units.formatWind(d.wind)}</span>
                  <span>{d.rain !== null && `${Math.round(d.rain)}% rain`}</span>
                </li>
              ))}
            </ol>
          </figure>
        )}
      </div>
      <details>
        <summary>All {stations.length} stations as a table</summary>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Station</th><th>Newest reading</th><th>Wind</th><th>Gust</th><th>Air</th><th>Pressure</th><th>Visibility</th></tr></thead>
            <tbody>
              {sorted.map((s) => (
                <tr key={s.id}>
                  <td data-label="Station">{s.name}, {s.state}</td>
                  <td data-label="Newest">{hour(s.newestDataAt)}</td>
                  <td data-label="Wind">{s.latest.windSpeed !== null && `${units.formatWind(s.latest.windSpeed)}${s.latest.windDirection === null ? '' : `, ${compass(s.latest.windDirection)}`}`}</td>
                  <td data-label="Gust">{s.latest.windGust !== null && units.formatWind(s.latest.windGust)}</td>
                  <td data-label="Air">{s.latest.airTemperature !== null && units.formatTemperature(s.latest.airTemperature)}</td>
                  <td data-label="Pressure">{s.latest.pressure !== null && units.formatPressure(s.latest.pressure)}</td>
                  <td data-label="Visibility">{s.latest.visibility !== null && units.formatVisibility(s.latest.visibility)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <p className="source">
        <b>Newest reading {dayAndYear(station.newestDataAt)}.</b> {measures(station, 'visibility') ? 'Hourly airport reports, from NOAA’s Aviation Weather Center' : 'Buoys and shore stations, from NOAA’s National Data Buoy Center'}, collected
        every 20 minutes. Buoys measure wind a few metres above the water, where it is weaker than on a headland.
      </p>
    </>
  );
}
