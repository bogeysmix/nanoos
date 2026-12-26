import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { scaleLinear } from 'd3';
import { api, Button, Card, ErrorNote, Field, formatDateTime, Loadable, useAction, useFetch, type CostDay, type CostReport } from '@nanoos/shared';

const DAYS_SHOWN = 31;

function money(dollars: number): string {
  if (dollars > 0 && dollars < 0.01) return 'under $0.01';
  return dollars.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}
/** AWS counts days in UTC, whatever clock the reader has. */
const dayName = (day: string, options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }) => new Date(day).toLocaleDateString(undefined, { timeZone: 'UTC', ...options });

export function Costs() {
  const { data, loading, error, reload } = useFetch<CostReport>('/admin/costs');
  return (
    <main className="page">
      <h1>Costs</h1>
      <p className="muted prose">What this site costs on Amazon Web Services (AWS), in US dollars. It covers this site only, not anything else in the same AWS account.</p>
      <Loadable loading={loading} error={data ? null : error}>{data && <Report data={data} reload={reload} />}</Loadable>
    </main>
  );
}

function Report({ data, reload }: { data: CostReport; reload: () => void }) {
  const month = dayName(data.today, { month: 'long' });
  const waiting = 'Needs one whole day of costs first';
  return (
    <>
      {data.pretend && <p className="notice">These numbers are made up. The real ones are on the live site.</p>}
      {data.days.length === 0 ? (
        <Card title="No costs to show yet">
          <p className="prose">AWS has not reported any costs labeled as this site’s. After the labels are turned on, AWS can take a day or two to use them.</p>
        </Card>
      ) : (
        <>
          <dl className="card cost-tiles">
            <Tile name={`${month}, projected`} value={data.monthProjected} note={data.monthProjected === null ? waiting : 'So far, plus the daily average for the days left'} lead />
            <Tile name={`${month} so far`} value={data.monthSoFar} note={`Through ${dayName(data.today)}`} />
            <Tile name="Daily average" value={data.dailyAverage} note={data.dailyAverage === null ? waiting : 'Over the last 7 fully counted days, or fewer'} />
            <Tile name="A full month" value={data.fullMonth} note={data.fullMonth === null ? waiting : '30 days at the daily average'} />
          </dl>
          <Card title="Each day"><DailyCosts days={data.days.slice(-DAYS_SHOWN)} /></Card>
        </>
      )}
      <Budget data={data} month={month} onSaved={reload} />
      {data.services.length > 0 && <Card title={`Where it goes in ${month}`}><Services services={data.services} /></Card>}
      <p className="muted prose cost-foot">
        Last asked AWS {formatDateTime(data.fetchedAt)}. AWS is up to a day behind, and this page asks again after six hours.
        Not included: the domain name (a yearly fee, and $0.50 a month for its records), tax, and the $0.01 AWS charges each time this page asks.
      </p>
    </>
  );
}

function Tile({ name, value, note, lead }: { name: string; value: number | null; note: string; lead?: boolean }) {
  return (
    <div data-lead={lead}>
      <dt>{name}</dt>
      <dd>{value === null ? '–' : money(value)}</dd>
      <dd className="muted">{note}</dd>
    </div>
  );
}

const H = 220;
const M = { top: 14, right: 4, bottom: 26, left: 48 };

function DailyCosts({ days }: { days: CostDay[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const watch = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);
  const most = Math.max(...days.map((day) => day.amount), 0.01);
  const y = scaleLinear().domain([0, most]).nice(4).range([H - M.bottom, M.top]);
  const slot = Math.max(width - M.left - M.right, 1) / Math.max(days.length, 7); // a few days do not become a few walls
  const thick = Math.max(Math.min(24, slot - 2), 1);
  const every = Math.ceil(70 / slot); // days between names, so that they never touch
  const crowded = slot < 50; // the last name would stick out
  const ticks = y.ticks(4);
  const digits = ticks.every(Number.isInteger) ? 0 : 2;
  const picked = at === null ? null : days[at]!;
  const counting = days.some((day) => !day.settled);

  const keys = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!by) return;
    e.preventDefault();
    setAt((now) => Math.min(Math.max((now ?? days.length) + by, 0), days.length - 1));
  };
  const bar = (day: CostDay, n: number) => {
    const left = M.left + n * slot + (slot - thick) / 2;
    const top = y(Math.max(day.amount, 0));
    const r = Math.min(4, thick / 2, H - M.bottom - top);
    return `M${left} ${H - M.bottom}V${top + r}q0 ${-r} ${r} ${-r}h${thick - 2 * r}q${r} 0 ${r} ${r}V${H - M.bottom}z`;
  };

  return (
    <>
      <div className="cost-read">
        <span aria-live="polite">{picked ? <><strong>{money(picked.amount)}</strong> on {dayName(picked.day)}{!picked.settled && ', still being counted'}</> : 'Pick a day to read its cost'}</span>
        {counting && <span className="cost-key"><i />Still being counted</span>}
      </div>
      <div ref={box}>{width > 0 && <svg className="cost-days" width={width} height={H} role="group" aria-label="Cost of each day. Use the arrow keys to read them." tabIndex={0}
        onKeyDown={keys} onBlur={() => setAt(null)} onPointerLeave={(e) => e.pointerType === 'mouse' && setAt(null)}>
        {ticks.map((tick) => (
          <g key={tick}>
            <path className="cost-grid" d={`M${M.left} ${y(tick)}H${width - M.right}`} />
            <text x={M.left - 8} y={y(tick)} dy="0.32em" textAnchor="end">${tick.toFixed(digits)}</text>
          </g>
        ))}
        {days.map((day, n) => (
          <g key={day.day} data-on={n === at} data-counting={!day.settled} onPointerEnter={() => setAt(n)} onPointerDown={() => setAt(n)}>
            <rect className="cost-hit" x={M.left + n * slot} y={M.top} width={slot} height={H - M.top - M.bottom} />
            {day.amount > 0 && <path className="cost-bar" d={bar(day, n)} />}
            {(days.length - 1 - n) % every === 0 && <text x={M.left + (crowded && n === days.length - 1 ? n + 1 : n + 0.5) * slot} y={H - 6} textAnchor={crowded && n === days.length - 1 ? 'end' : 'middle'}>{dayName(day.day)}</text>}
          </g>
        ))}
      </svg>}</div>
      <details className="cost-table">
        <summary>Show as a table</summary>
        <ul>{[...days].reverse().map((day) => <li key={day.day}><span>{dayName(day.day)}{!day.settled && <small className="muted"> still being counted</small>}</span><span>{money(day.amount)}</span></li>)}</ul>
      </details>
    </>
  );
}

function Services({ services }: { services: CostReport['services'] }) {
  const most = Math.max(...services.map((each) => each.amount), 0.01);
  return (
    <ul className="cost-services">
      {services.map((each) => (
        <li key={each.name}>
          <span>{each.name}</span><span>{money(each.amount)}</span>
          <i aria-hidden="true"><b style={{ width: `${(Math.max(each.amount, 0) / most) * 100}%` }} /></i>
        </li>
      ))}
    </ul>
  );
}

function Budget({ data, month, onSaved }: { data: CostReport; month: string; onSaved: () => void }) {
  const { budget, monthSoFar, monthProjected } = data;
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState('');
  const action = useAction();
  const save = async (next: number | null) => {
    if (!(await action.run(() => api.patch('/admin/costs', { budget: next })))) return;
    setEditing(false);
    onSaved();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save(Number(amount));
  };
  const heading = Math.max(monthProjected ?? 0, monthSoFar);
  const over = budget !== null && heading > budget;

  return (
    <Card title="Monthly budget">
      {budget === null ? !editing && <p className="muted prose">No budget is set. Set one to see how the month compares with it.</p> : (
        <>
          <p>
            <strong>{money(monthSoFar)}</strong> of {money(budget)} spent in {month}.{' '}
            {monthSoFar > budget ? 'The month is already over budget.'
              : monthProjected !== null && (over ? `On course to go over by ${money(monthProjected - budget)}.` : `On course to stay under by ${money(budget - monthProjected)}.`)}
          </p>
          <div className="cost-meter" data-over={over} role="meter" aria-label="Share of the budget spent" aria-valuemin={0} aria-valuemax={budget} aria-valuenow={Math.min(Math.max(monthSoFar, 0), budget)}>
            <i style={{ width: `${Math.min(Math.max(monthSoFar / budget, 0), 1) * 100}%` }} />
          </div>
        </>
      )}
      {editing ? (
        <form className="cost-budget" onSubmit={submit}>
          <Field label="Dollars a month" hint="Only for comparing. Going over it does not stop anything.">
            <input type="number" inputMode="decimal" min="1" max="100000" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required autoFocus />
          </Field>
          <div>
            <Button type="submit" variant="primary" disabled={action.busy}>{action.busy ? 'Saving…' : 'Save budget'}</Button>
            {budget !== null && <Button disabled={action.busy} onClick={() => save(null)}>Remove budget</Button>}
            <Button variant="quiet" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </form>
      ) : <Button className="cost-edit" onClick={() => { setAmount(budget === null ? '' : String(budget)); setEditing(true); }}>{budget === null ? 'Set a budget' : 'Change budget'}</Button>}
      {action.error && <ErrorNote>{action.error}</ErrorNote>}
    </Card>
  );
}
