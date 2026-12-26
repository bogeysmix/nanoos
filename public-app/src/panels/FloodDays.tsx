import { Loadable, useFetch, type FloodPanel } from '@nanoos/shared';
import { inside, type Area } from '../coast/areas';
import { BarChart } from '../charts/BarChart';
import { nearestTo, type Spot } from '../place';
import { day, dayAndYear, monthAndYear, useUnits } from '../units';
import { Whose } from './Whose';

const LEVELS = [{ id: 'minor', name: 'Minor', color: '#8fbdd3' }, { id: 'moderate', name: 'Moderate', color: '#1f7bab' }, { id: 'major', name: 'Major', color: '#0c324e' }] as const;
const at = (date: string) => `${date}T20:00:00Z`;

/** Days on which the tide reached a flood level, year by year. */
export function FloodDays({ area, place }: { area: Area; place: Spot }) {
  const units = useUnits();
  const flood = useFetch<FloodPanel>('/public/panels/flood-days');
  const here = (flood.data?.items ?? []).filter((g) => inside(area, g));
  const item = nearestTo(place, here);
  return (
    <Loadable loading={flood.loading} error={flood.error}>
      {!item ? <p className="empty">NOAA has no flood levels for the gauges here.</p> : (() => {
        const { years } = item;
        const newest = years.at(-1)!;
        const outlook = item.outlook.findLast((o) => o.low !== null && o.high !== null);
        const until = at(item.newestDataAt.slice(0, 10));
        const most = years.reduce((a, b) => (b.minor > a.minor ? b : a));
        const every = [5, 10, 20].find((n) => years.length / n <= 6) ?? 25;
        const step = [1, 2, 5, 10, 20].find((n) => most.minor / n <= 6) ?? 50;
        const span = outlook?.low === outlook?.high ? `${outlook?.low}` : `${outlook?.low} to ${outlook?.high}`;
        return (
          <>
            <div className="picker">
              <Whose kind="Tide gauge" item={item} place={place} />
              <p className="reading">
                <b>{newest.minor} flood {newest.minor === 1 ? 'day' : 'days'}</b> in {newest.year}, up to {day(until)}
                <span>
                  {most.minor > 0 && (most === newest ? 'Already the most of any year on record. ' : `The most in one year was ${most.minor}, in ${most.year}. `)}
                  {outlook && `NOAA expects ${span} from May ${outlook.year} to April ${outlook.year + 1}.`}
                </span>
              </p>
            </div>
            <div className="pair pair-wide">
              <figure>
                <figcaption><h4>Flood days in each year since {years[0]!.year}</h4><p>Days when the water at the gauge passed the level at which low ground begins to flood. This chart always shows the whole record.</p></figcaption>
                <BarChart label={`Flood days a year at ${item.name}`} height={260}
                  legend={LEVELS.filter((l, i) => !i || years.some((y) => y[l.id] > 0))}
                  bars={years.map((y) => ({
                    title: String(y.year),
                    parts: [{ value: y.minor - y.moderate, color: LEVELS[0].color }, { value: y.moderate - y.major, color: LEVELS[1].color }, { value: y.major, color: LEVELS[2].color }],
                    lines: [`${y.minor} flood ${y.minor === 1 ? 'day' : 'days'}`, ...(y.moderate ? [`${y.moderate} of them moderate or higher`] : []), ...(y.daysMeasured < 330 ? [`Measured on ${y.daysMeasured} days`] : [])],
                  }))}
                  ticks={years.flatMap((y, i) => (y.year % every === 0 ? [{ at: i, text: String(y.year) }] : []))}
                  yTicks={Array.from({ length: 12 }, (_, i) => i * step)} include={[4]} formatTick={String} />
              </figure>
              <figure>
                <figcaption><h4>The latest floods</h4><p>The highest water of each day, from mean sea level.{item.levels.minor !== null && ` Minor flooding begins at ${units.formatLevel(item.levels.minor)}.`}</p></figcaption>
                {!item.floods.length ? <p className="empty">None on record.</p> : (
                  <ol className="floods">
                    {item.floods.slice(-7).reverse().map((f) => <li key={f.date}><b>{dayAndYear(at(f.date))}</b><span>{LEVELS.find((l) => l.id === f.level)!.name}</span><span>{units.formatLevel(f.height)}</span></li>)}
                  </ol>
                )}
              </figure>
            </div>
            <details>
              <summary>Every year as a table</summary>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Year</th><th>Flood days</th><th>Moderate or higher</th><th>Major</th><th>Days measured</th></tr></thead>
                  <tbody>{[...years].reverse().map((y) => <tr key={y.year}><td data-label="Year">{y.year}</td><td data-label="Flood days">{y.minor}</td><td data-label="Moderate">{y.moderate}</td><td data-label="Major">{y.major}</td><td data-label="Measured">{y.daysMeasured}</td></tr>)}</tbody>
                </table>
              </div>
            </details>
            <p className="source">
              <b>Checked through {monthAndYear(until)}.</b> <a href="https://tidesandcurrents.noaa.gov/high-tide-flooding/">NOAA’s high tide flooding record</a>, which adds a month once it has been checked. It counts the
              water level at the gauge, without waves running up the beach, and does not say that a street flooded. A higher sea makes later years flood more easily.
            </p>
          </>
        );
      })()}
    </Loadable>
  );
}
