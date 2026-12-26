import type { GliderLine } from '@nanoos/shared';
import { atDepth, UPPER, warming, type Crossing } from '../analysis';
import { Legend } from '../coast/CoastView';
import { More } from '../More';
import { Section } from '../charts/Section';
import { gradient, TEMPERATURE, temperatureColor } from '../colors';
import { dateRange, dayAndYear, useUnits } from '../units';

export interface LineChoice { earlier?: string; later?: string }
export interface Choice { line: GliderLine; all: Crossing[]; earlier: Crossing | undefined; later: Crossing | undefined }

export function GliderLines({ choices, lineId, onLine, onPick }: { choices: Choice[]; lineId: string; onLine: (id: string) => void; onPick: (id: string, choice: LineChoice) => void }) {
  const units = useUnits();
  const choice = choices.find((c) => c.line.id === lineId) ?? choices[0];
  if (!choice) return null;
  const { line, all, earlier, later } = choice;
  const change = earlier && later && earlier !== later ? warming(earlier, later, line.depthStep) : null;
  const both = [earlier, later].filter((c) => c !== undefined);
  const deepest = line.depthStep * (line.columns[0]?.temperature.length ?? 1);
  const reach = Math.ceil(Math.max(...both.flatMap((c) => c.columns.map((p) => p.offshore)), 10) / 10) * 10 + 5;
  const depths = [5, 50, 100, 200, 500].filter((d) => d < deepest);

  const pick = (which: 'earlier' | 'later', crossing: Crossing) => (
    <label>{which === 'earlier' ? 'Compare' : 'With'}
      <select value={crossing.id} onChange={(e) => onPick(line.id, { [which]: e.target.value })}>
        {all.map((c) => <option key={c.id} value={c.id}>{dateRange(c.from, c.to)}</option>)}
      </select>
    </label>
  );

  return (
    <>
      <p className="lede">Underwater gliders zigzag between the coast and deep water for months, measuring as they dive. Each picture is one crossing, seen as a slice through the ocean.</p>
      <div className="switch" role="group" aria-label="Glider line">
        {choices.map((c) => <button key={c.line.id} type="button" aria-pressed={c === choice} onClick={() => onLine(c.line.id)}>{c.line.name}</button>)}
      </div>
      {change !== null && later && earlier && (
        <p className="reading">
          {Math.abs(change) < 0.1 ? <b>Hardly any change</b> : <b>{units.formatWarming(change)} {change > 0 ? 'warmer' : 'cooler'}</b>} in the top {units.formatDepth(UPPER)}
          <span>{dateRange(later.from, later.to)} against {dateRange(earlier.from, earlier.to)}, only where the glider passed the same places. Part of any change is the season.</span>
        </p>
      )}
      <div className="pair">
        {([['earlier', earlier], ['later', later]] as const).map(([which, crossing]) => crossing && (
          <figure key={which}>
            <figcaption className="picker">{pick(which, crossing)}</figcaption>
            <Section crossing={crossing} step={line.depthStep} deepest={deepest} reach={reach} name={`${line.name}, ${dateRange(crossing.from, crossing.to)}`} />
          </figure>
        ))}
      </div>
      <Legend title="Water temperature" background={gradient(temperatureColor, ...TEMPERATURE)} ends={[units.formatTemperature(TEMPERATURE[0]), '', units.formatTemperature(TEMPERATURE[1])]} />
      <More label="Temperature by depth, and where this comes from">
        <p className="source">
          <b>Newest data {dayAndYear(line.newestDataAt)}.</b> {line.name} line, {line.deployments.map((d, i) => <span key={d}>{i > 0 && ', '}<a href={`https://gliders.ioos.us/erddap/tabledap/${d}.html`}>{d}</a></span>)}, from
          the IOOS glider archive. Averaged over 12 hours and {units.formatDepth(line.depthStep)} of depth. Depth is stretched near the surface. Most of these readings
          have had no quality check.
        </p>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Depth</th>{both.map((c) => <th key={c.id}>{dateRange(c.from, c.to)}</th>)}</tr></thead>
            <tbody>
              {depths.map((d) => (
                <tr key={d}>
                  <td data-label="Depth">{units.formatDepth(d)}</td>
                  {both.map((c) => { const t = atDepth(c, line.depthStep, d); return <td key={c.id} data-label={dateRange(c.from, c.to)}>{t === null ? '' : units.formatTemperature(t)}</td>; })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </More>
    </>
  );
}
