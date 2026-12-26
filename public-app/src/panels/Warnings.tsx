import type { WarningPanel } from '@nanoos/shared';
import { hour } from '../units';
import { grouped, recent, type WarningGroup } from '../weather';
import type { Area } from '../coast/areas';

const listed = (groups: WarningGroup[], most = 3) => {
  const names = groups.slice(0, most).map((g) => g.name);
  const more = groups.length - names.length;
  if (more) names.push(`${more} other${more === 1 ? '' : 's'}`);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
};

/** What the National Weather Service warns of along this coast, now. It says nothing when nothing is in force, and says so when it can't know. */
export function Warnings({ panel, area }: { panel: WarningPanel; area: Area }) {
  const now = Date.now();
  const groups = grouped(panel.items, area.box, now);
  const fresh = recent(panel.generatedAt, now);
  if (!groups.length && fresh) return null;
  return (
    <details className="warnings" data-severity={groups[0]?.severity}>
      <summary>
        <svg viewBox="0 0 20 18" aria-hidden="true"><path d="M10 1 19 17H1Z" /><path d="M10 7v4.5M10 13.4v1.6" /></svg>
        <span>{groups.length ? <><span className="wide"><b>{listed(groups)}</b> along this coast</span><span className="narrow"><b>{listed(groups, 1)}</b></span></> : <b>Weather warnings could not be checked just now</b>}</span>
      </summary>
      {!fresh && <p>This list is from {hour(panel.generatedAt)} Pacific and may be out of date.</p>}
      {groups.map((group) => (
        <section key={group.name}>
          <h2>{group.name}</h2>
          <ul>
            {group.warnings.map((w) => (
              <li key={w.id}>
                <b>{w.areas.replaceAll('; ', ', ')}</b> {Date.parse(w.startsAt) > now ? `from ${hour(w.startsAt)} ` : ''}until {hour(w.endsAt)}
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p>From the National Weather Service. For what to do, and the newest warnings, go to <a href="https://www.weather.gov/">weather.gov</a>.</p>
    </details>
  );
}
