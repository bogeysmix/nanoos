import type { ReactNode } from 'react';
import { gradient } from '../colors';
import { useUnits } from '../units';
import { MEASURES, type Measure } from '../weather';
import { Legend } from './CoastView';

/** What the map and the charts show. `ocean` is offered over the map, where it means everything measured in the water. */
export function MeasureSwitch({ chosen, onChoose, ocean, label }: { chosen: Measure | null; onChoose: (measure: Measure | null) => void; ocean?: boolean; label: string }) {
  return (
    <div className="measures" role="group" aria-label={label}>
      {ocean && <button type="button" aria-pressed={!chosen} onClick={() => onChoose(null)}>Ocean</button>}
      {MEASURES.map((m) => (
        <button key={m.id} type="button" aria-pressed={m === chosen} onClick={() => onChoose(m)}><span className="wide">{m.name}</span><span className="narrow">{m.short}</span></button>
      ))}
    </div>
  );
}

/** Over the map: the choice, and what its colors mean. */
export function MeasureBar({ chosen, onChoose, children }: { chosen: Measure | null; onChoose: (measure: Measure | null) => void; /** Said while the ocean is shown. */ children: ReactNode }) {
  const units = useUnits();
  return (
    <div className="measure-bar">
      <MeasureSwitch chosen={chosen} onChoose={onChoose} ocean label="What the map shows" />
      {chosen ? (
        <Legend title={chosen.name} background={gradient(chosen.color, ...chosen.scale)} ends={chosen.scale.map((v) => chosen.format(units, v))} />
      ) : <p>{children}</p>}
    </div>
  );
}
