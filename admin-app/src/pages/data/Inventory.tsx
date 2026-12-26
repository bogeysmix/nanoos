import { useState } from 'react';
import { Link } from 'react-router';
import { Empty, type Inventory as Held, type InventorySource } from '@nanoos/shared';
import { count, day, monthTicks, pageOf, photos, short, size } from './format';

interface Span { from: number; to: number }

/** Every source on one time line: which dates it covers, and how much of it there is. */
export function Inventory({ held }: { held: Held }) {
  const dated = held.sources.filter((source) => source.since && source.until);
  if (!held.sources.length) return <Empty>Nothing has been collected yet. The first collection runs overnight.</Empty>;
  const span = { from: Math.min(...dated.map((s) => Date.parse(s.since!))), to: Math.max(...dated.map((s) => Date.parse(s.until!))) };
  const values = held.sources.reduce((sum, source) => sum + source.readings, 0);
  const maps = held.sources.reduce((sum, source) => sum + source.mapDays, 0);
  const pictures = held.sources.reduce((sum, source) => sum + source.photos, 0);
  return (
    <>
      <dl className="figures">
        {dated.length > 0 && <div><dt>oldest data</dt><dd>{day(span.from)}</dd></div>}
        <div><dt>station values, past year</dt><dd>{short(values)}</dd></div>
        <div><dt>daily maps</dt><dd>{maps.toLocaleString()}</dd></div>
        {pictures > 0 && <div><dt>camera photos</dt><dd>{pictures.toLocaleString()}</dd></div>}
        <div><dt>in {count(held.files, 'file')}</dt><dd>{size(held.bytes)}</dd></div>
      </dl>
      <section className="card inv">
        <div className="inv-row inv-head">
          <span>Source</span>
          {dated.length > 0 && <Axis {...span} />}
          <span className="inv-size">Size</span>
        </div>
        {held.sources.map((source) => <Source key={source.id} source={source} span={span} />)}
      </section>
    </>
  );
}

function Axis({ from, to }: Span) {
  return (
    <div className="inv-axis" aria-hidden="true">
      {monthTicks(from, to, 6).map((tick) => <span key={tick.at} style={{ left: `${((tick.at - from) / (to - from)) * 100}%` }}>{tick.text}</span>)}
    </div>
  );
}

function Bar({ since, until, span }: { since?: string | null; until?: string | null; span: Span }) {
  if (!since || !until) return <div className="inv-when"><span className="muted">No dates</span></div>;
  const whole = span.to - span.from || 1;
  const left = ((Date.parse(since) - span.from) / whole) * 100;
  const width = ((Date.parse(until) - Date.parse(since)) / whole) * 100;
  return (
    <div className="inv-when">
      <div className="inv-track"><i style={{ left: `${left}%`, width: `max(4px, ${width}%)` }} /></div>
      <span className="muted">{day(since)} to {day(until)}</span>
    </div>
  );
}

function Source({ source, span }: { source: InventorySource; span: Span }) {
  const [open, setOpen] = useState(false);
  const what = [
    source.items.length > 0 && count(source.items.length, 'place'),
    source.readings > 0 && `${short(source.readings)} values`,
    source.mapDays > 0 && count(source.mapDays, 'daily map'),
    source.photos > 0 && photos(source.photos, source.hidden),
  ].filter(Boolean).join(', ');
  return (
    <div className="inv-source">
      <div className="inv-row">
        <button type="button" className="inv-name" aria-expanded={open} onClick={() => setOpen(!open)}>
          <strong>{source.title}</strong>
          <span className="muted">{what}</span>
        </button>
        <Bar since={source.since} until={source.until} span={span} />
        <span className="inv-size">{size(source.bytes)}<span className="muted">{count(source.files, 'file')}</span></span>
      </div>
      {open && (
        <div className="inv-inside">
          <p className="inv-places">Open its files: {source.places.map((key) => <Link key={key} to={pageOf(key)}>{key}</Link>)}</p>
          {source.items.map((item) => (
            <div className="inv-row" key={item.id}>
              <span className="inv-item">{item.key ? <Link to={pageOf(item.key)}>{item.name}</Link> : item.name}</span>
              {item.key ? <Bar since={item.since} until={item.until} span={span} /> : <span />}
              <span className="inv-size">{item.photos ? photos(item.photos, item.hidden) : item.readings ? `${short(item.readings)} values` : ''}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
