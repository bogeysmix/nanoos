import { kmBetween, together, type Spot } from '../place';
import { useUnits } from '../units';

/** Which instrument a panel reads for the chosen place, and how far away it is. */
export function Whose({ kind, item, place }: { kind: string; item: Spot; place: Spot }) {
  const units = useUnits();
  return (
    <p className="whose">
      {kind}
      <b>{item.name}, {item.state}</b>
      {!together(item, place) && <span>{units.formatDistance(kmBetween(item, place))} from {place.name}</span>}
    </p>
  );
}
