import { useState } from 'react';
import { Loadable, useFetch, type SeaPanel, type SeaStretch } from '@nanoos/shared';
import { More } from '../More';
import { BarChart } from '../charts/BarChart';
import type { Area } from '../coast/areas';
import { rankOf } from '../analysis';
import { monthAndYear, ordinal, useUnits } from '../units';

const at = (month: string) => `${month}-15T20:00:00Z`;
const monthName = (month: string) => monthAndYear(at(month)).split(' ')[0]!;

/** The sea off one stretch of coast against normal, a bar for every month since September 1981. */
export function SeaSince({ area, onMonth }: { area: Area; /** Shows a month on the map. */ onMonth?: (month: string) => void }) {
  const units = useUnits();
  const sea = useFetch<SeaPanel>('/public/panels/sst-since-1981');
  const [chosen, setChosen] = useState<string | null>(null);
  const here = (sea.data?.items ?? []).filter((s) => s.lat >= area.box.south && s.lat <= area.box.north).sort((a, b) => b.lat - a.lat);
  const stretch: SeaStretch | undefined = here.find((s) => s.id === chosen) ?? here[0];
  return (
    <Loadable loading={sea.loading} error={sea.error}>
      {!stretch ? <p className="empty">There is no record for this stretch of coast.</p> : (() => {
        const { months } = stretch;
        const last = months.at(-1)!;
        const rank = rankOf(months, last);
        const name = monthName(last.month);
        const over = last.days < 28 ? ' so far' : '';
        const ticks = units.system === 'us' ? [-9, -6, -3, 0, 3, 6, 9, 12, 15].map((f) => f / 1.8) : [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8];
        const said = (v: number) => `${units.formatWarming(v)} ${v < 0 ? 'cooler' : 'warmer'} than normal`;
        const tens = months.flatMap((m, i) => (m.month.endsWith('-01') && Number(m.month.slice(0, 4)) % (months.length > 240 ? 10 : months.length > 96 ? 5 : 1) === 0 ? [{ at: i, text: m.month.slice(0, 4) }] : []));
        const byYear = new Map<string, number[]>();
        for (const m of months) byYear.set(m.month.slice(0, 4), [...(byYear.get(m.month.slice(0, 4)) ?? []), m.anomaly]);
        return (
          <>
            {here.length > 1 && (
              <div className="switch" role="group" aria-label="Stretch of coast">
                {here.map((s) => <button key={s.id} type="button" aria-pressed={s === stretch} onClick={() => setChosen(s.id)}>{s.name}</button>)}
              </div>
            )}
            <p className="reading">
              <b>{said(last.anomaly)}</b> off {stretch.name} in {monthAndYear(at(last.month))}{over}
              <span>{rank && `${rank.place === 1 ? `The warmest ${name}` : `The ${ordinal(rank.place)} warmest ${name}`} of ${rank.of} on this record${over}. `}The water averaged {units.formatTemperature(last.temperature)}.</span>
            </p>
            <figure className="alone">
              <figcaption><p>Each bar is a month: warmer than normal goes up, cooler goes down.{onMonth && ' Choose one to see it on the map.'} This chart always shows the whole record.</p></figcaption>
              <BarChart label={`Monthly sea surface temperature against normal off ${stretch.name}`} height={280}
                bars={months.map((m) => ({ title: monthAndYear(at(m.month)), parts: [{ value: m.anomaly, color: m.anomaly < 0 ? '#1f7bab' : '#a62c47' }], lines: [said(m.anomaly), units.formatTemperature(m.temperature)] }))}
                ticks={tens} yTicks={ticks} formatTick={(v) => (v ? `${v > 0 ? '+' : '−'}${Math.round(Math.abs(v) * (units.system === 'us' ? 1.8 : 1))} ${units.temperatureUnit}` : 'normal')}
                onPick={onMonth && ((i) => onMonth(`${months[i]!.month}-01`))} />
            </figure>
            <More label="Every year, and where this comes from">
              <p className="source">
                <b>NOAA OISST v2.1</b>, from satellites, ships and buoys, within about 120 km of the shore between {stretch.south}° and {stretch.north}° north. Normal here is
                the 1971 to 2000 average, which was cooler than the years the daily map compares with, so the two can’t be set side by side.
              </p>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Year</th><th>Average against normal</th><th>Months</th></tr></thead>
                  <tbody>{[...byYear].reverse().map(([year, all]) => <tr key={year}><td data-label="Year">{year}</td><td data-label="Average">{said(all.reduce((a, b) => a + b, 0) / all.length)}</td><td data-label="Months">{all.length}</td></tr>)}</tbody>
                </table>
              </div>
            </More>
          </>
        );
      })()}
    </Loadable>
  );
}
