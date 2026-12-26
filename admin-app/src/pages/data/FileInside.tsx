import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Button, Empty, Loadable, useFetch, type MapField, type OpenFile } from '@nanoos/shared';
import { Rows } from '../workspace/Rows';
import { count, hour } from './format';
import { MapPicture } from './MapPicture';
import { SeriesChart } from './SeriesChart';

const PAGE = 200;
type Obj = Record<string, unknown>;
const isObj = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);
const plain = (value: unknown) => typeof value !== 'object' || value === null;
const isNumbers = (value: unknown): value is (number | null)[] => Array.isArray(value) && value.length > 0 && value.every((v) => v === null || typeof v === 'number');
const isMap = (value: unknown): value is MapField => isObj(value) && isNumbers(value.values) && typeof value.width === 'number' && typeof value.height === 'number' && value.values.length === value.width * value.height;

/** What is inside one file: a table, or JSON that is stepped into one level at a time with `?at=items/3`. */
export function FileInside({ path }: { path: string }) {
  const [params, setParams] = useSearchParams();
  const asked = Number(params.get('from'));
  const from = Number.isInteger(asked) && asked > 0 ? asked : 0;
  const { data, loading, error } = useFetch<OpenFile>(`/admin/files/open?key=${encodeURIComponent(path)}&from=${from}`);
  const stale = data?.key !== path;
  return (
    <Loadable loading={loading} error={error}>
      {data && (
        <section className={`card inside${stale ? ' stale' : ''}`} aria-busy={stale}>
          {data.kind === 'table' && (
            <>
              {data.rows!.length ? <Rows columns={data.columns!} rows={data.rows!} /> : <Empty>There are no rows here.</Empty>}
              <Pager first={data.first!} shown={data.rows!.length} total={data.total!} go={(first) => setParams(first ? { from: String(first) } : {})} />
            </>
          )}
          {data.kind === 'json' && <Json root={data.value} at={params.get('at')} go={(at) => setParams(at.length ? { at: at.map(encodeURIComponent).join('/') } : {})} />}
          {data.kind === 'text' && <><pre className="inside-text">{data.text}</pre>{data.cut && <p className="muted">Only the beginning is shown. Download the file for the rest.</p>}</>}
          {data.kind === 'image' && (
            <>
              {data.hidden && <p className="notice">Hidden from the public site. Only admins can see it here.</p>}
              <img className="inside-photo" src={data.url} alt={`Photo ${path.slice(path.lastIndexOf('/') + 1)}`} />
            </>
          )}
          {data.kind === 'none' && <Empty>This file cannot be shown here. You can download it.</Empty>}
        </section>
      )}
    </Loadable>
  );
}

function Pager({ first, shown, total, go }: { first: number; shown: number; total: number; go: (first: number) => void }) {
  return (
    <p className="data-foot">
      <span className="muted">{shown ? `Rows ${(first + 1).toLocaleString()} to ${(first + shown).toLocaleString()} of ${total.toLocaleString()}` : count(total, 'row')}</span>
      {(first > 0 || first + shown < total) && (
        <span className="files-tools">
          <Button disabled={first === 0} onClick={() => go(Math.max(0, first - PAGE))}>Earlier rows</Button>
          <Button disabled={first + shown >= total} onClick={() => go(first + PAGE)}>Later rows</Button>
        </span>
      )}
    </p>
  );
}

// ---------- JSON ----------
/** A list's row is called by its name where it has one. */
const nameOf = (value: unknown, key: string) => {
  const known = isObj(value) ? value.name ?? value.id ?? value.at : null;
  return plain(known) && known != null ? String(known) : key;
};
const sizeOf = (value: unknown) => (isNumbers(value) ? count(value.length, 'number') : Array.isArray(value) ? count(value.length, 'entry', 'entries') : count(Object.keys(value as Obj).length, 'field'));

function Json({ root, at, go }: { root: unknown; at: string | null; go: (at: string[]) => void }) {
  let value = root;
  let parent: unknown = null;
  const steps: { key: string; name: string }[] = [];
  for (const part of (at ?? '').split('/').filter(Boolean)) {
    const key = decode(part);
    if (plain(value) || !Object.hasOwn(value as Obj, key)) break; // the next file may not have the same insides
    parent = value;
    value = (value as Obj)[key];
    steps.push({ key, name: Array.isArray(parent) ? nameOf(value, `Entry ${Number(key) + 1}`) : key });
  }
  const here = steps.map((step) => step.key);
  return (
    <>
      {steps.length > 0 && (
        <nav className="trail" aria-label="Where you are in the file">
          <ol>
            <li><button type="button" onClick={() => go([])}>Whole file</button></li>
            {steps.map((step, n) => <li key={n}>{n === steps.length - 1 ? <strong aria-current="location">{step.name}</strong> : <button type="button" onClick={() => go(here.slice(0, n + 1))}>{step.name}</button>}</li>)}
          </ol>
        </nav>
      )}
      <Value key={here.join('/')} value={value} parent={parent} name={here.at(-1) ?? ''} go={(key) => go([...here, key])} />
    </>
  );
}

const decode = (part: string) => {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};

function timesOf(value: unknown): { start: number; step: number } | null {
  if (!isObj(value) || typeof value.startAt !== 'string') return null;
  return { start: Date.parse(value.startAt), step: (typeof value.stepHours === 'number' ? value.stepHours : 1) * 3_600_000 };
}

function Value({ value, parent, name, go }: { value: unknown; parent: unknown; name: string; go: (key: string) => void }) {
  if (Array.isArray(value)) {
    const times = isNumbers(value) ? timesOf(parent) : null;
    return (
      <>
        {times && <SeriesChart name={name} values={value} {...times} />}
        <List list={value} times={times} go={go} />
      </>
    );
  }
  if (!isObj(value)) return <p>{String(value)}</p>;
  const fields = Object.entries(value);
  const times = timesOf(value);
  return (
    <>
      {isMap(value) && <MapPicture field={value} />}
      <dl className="data-columns">{fields.filter(([, v]) => plain(v)).map(([key, v]) => <div key={key}><dt>{key}</dt><dd>{v === null ? 'empty' : String(v)}</dd></div>)}</dl>
      {times && fields.map(([key, v]) => isNumbers(v) && <SeriesChart key={key} name={key} values={v} {...times} />)}
      <ul className="inside-list">
        {fields.filter(([, v]) => !plain(v)).map(([key, v]) => (
          <li key={key}><button type="button" onClick={() => go(key)}><strong>{key}</strong><span className="muted">{sizeOf(v)}</span></button></li>
        ))}
      </ul>
    </>
  );
}

function List({ list, times, go }: { list: unknown[]; times: { start: number; step: number } | null; go: (key: string) => void }) {
  const [first, setFirst] = useState(0);
  const page = list.slice(first, first + PAGE);
  if (!list.length) return <Empty>This list is empty.</Empty>;
  const columns = [...new Set(page.flatMap((row) => (isObj(row) ? Object.keys(row).filter((key) => plain(row[key])) : [])))];
  const deeper = page.some((row) => !plain(row) && (!isObj(row) || Object.values(row).some((v) => !plain(v))));
  const text = (cell: unknown) => (cell === null || cell === undefined ? '–' : String(cell));
  return (
    <>
      <div className="ws-table">
        <table>
          <thead><tr>{deeper && <th>Open</th>}{columns.length ? columns.map((column) => <th key={column}>{column}</th>) : !deeper && <><th>{times ? 'time' : 'number'}</th><th>value</th></>}</tr></thead>
          <tbody>
            {page.map((row, n) => {
              const index = first + n;
              return (
                <tr key={index}>
                  {deeper && <td>{plain(row) ? text(row) : <button type="button" className="ws-link" onClick={() => go(String(index))}>{nameOf(row, `Entry ${index + 1}`)}</button>}</td>}
                  {columns.length ? columns.map((column) => <td key={column}>{text(isObj(row) ? row[column] : null)}</td>)
                    : !deeper && <><td>{times ? hour(times.start + index * times.step) : (index + 1).toLocaleString()}</td><td>{text(row)}</td></>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Pager first={first} shown={page.length} total={list.length} go={setFirst} />
    </>
  );
}
