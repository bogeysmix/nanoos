import type { WarningPanel } from '@nanoos/shared';
import type { Area } from '../coast/areas';
import type { Spot } from '../place';
import { hour, hoursBetween } from '../units';
import { cardOf, grouped, middles, recent, type WarningCard, type WarningGroup } from '../weather';

const listed = (groups: WarningGroup[], most = 3) => {
  const names = groups.slice(0, most).map((g) => g.name);
  const more = groups.length - names.length;
  if (more) names.push(`${more} other${more === 1 ? '' : 's'}`);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
};
const areasOf = (n: number) => `${n} area${n === 1 ? '' : 's'}`;

interface Props { panel: WarningPanel; area: Area; place: Spot | undefined; /** The kind shown on the map. */ mapped: string | null; onMap: (name: string | null) => void }

/** What the National Weather Service warns of along this coast, now. It says nothing when nothing is in force, and says so when it can't know. */
export function Warnings({ panel, area, place, mapped, onMap }: Props) {
  const now = Date.now();
  const groups = grouped(panel.items, area.box, now);
  const fresh = recent(panel.generatedAt, now);
  if (!groups.length && fresh) return null;
  const all = groups.map((group) => ({ group, card: cardOf(group, place) }));
  const here = all.filter(({ card }) => card.here.length > 0);
  const away = all.filter(({ card }) => card.here.length === 0);
  const cards = (some: typeof all) => (
    <ul className="warning-cards">
      {some.map(({ group, card }) => <li key={card.name}><Card card={card} place={place} now={now} mapped={mapped === card.name} onMap={middles(group).length ? onMap : undefined} /></li>)}
    </ul>
  );
  return (
    <details className="warnings" data-severity={groups[0]?.severity}>
      <summary>
        <svg viewBox="0 0 20 18" aria-hidden="true"><path d="M10 1 19 17H1Z" /><path d="M10 7v4.5M10 13.4v1.6" /></svg>
        <span>{groups.length ? <><span className="wide"><b>{listed(groups)}</b> along this coast</span><span className="narrow"><b>{listed(groups, 1)}</b></span></> : <b>Weather warnings could not be checked just now</b>}</span>
      </summary>
      <div className="warnings-open">
        <p>
          {fresh ? `Checked ${hour(panel.generatedAt)}.` : <b>This list is from {hour(panel.generatedAt)} and may be out of date.</b>} All times are Pacific. For what to do, and the newest warnings, go
          to <a href={place ? `https://forecast.weather.gov/MapClick.php?lat=${place.lat}&lon=${place.lon}` : 'https://www.weather.gov/'}>the National Weather Service{place && `’s page for ${place.name}`}</a>.
        </p>
        {place && groups.length > 0 && <h2>At or near {place.name}</h2>}
        {here.length > 0 ? cards(here) : place && groups.length > 0 && <p>None of the warnings along this coast reaches {place.name}.</p>}
        {away.length > 0 && <>{place && <h2>Elsewhere along this coast</h2>}<p>The hours can differ from area to area. Open a card to see them.</p>{cards(away)}</>}
      </div>
    </details>
  );
}

/** One kind of warning in two lines. Its areas are listed when it is opened. */
function Card({ card, place, now, mapped, onMap }: { card: WarningCard; place: Spot | undefined; now: number; mapped: boolean; onMap: ((name: string | null) => void) | undefined }) {
  const { windows, here } = card;
  // The hours at the place if it is covered, and otherwise from the first start to the last end.
  const some = here.length ? here : windows;
  const last = some.reduce((a, b) => (Date.parse(b.endsAt) > Date.parse(a.endsAt) ? b : a));
  const when = hoursBetween(some[0]!.startsAt, last.endsAt, now) + (here.length ? ' here' : '');
  return (
    <details className="warning">
      <summary>
        <span className="severity" data-severity={card.severity}>{card.severity === 'Unknown' ? 'Not rated' : card.severity}</span>
        <b>{card.name}</b>
        <span>{when}<i> · </i>{areasOf(card.areas)}</span>
      </summary>
      {onMap && <button type="button" aria-pressed={mapped} onClick={() => onMap(mapped ? null : card.name)}>{mapped ? 'Take it off the map' : 'Show on the map'}</button>}
      {windows.map((w) => (
        <section key={w.startsAt + w.endsAt}>
          <h3>{hoursBetween(w.startsAt, w.endsAt, now)}{w.here && place && <small> includes {place.name} or close to it</small>}</h3>
          <ul>{w.areas.map((a) => <li key={a}>{a}</li>)}</ul>
        </section>
      ))}
    </details>
  );
}
