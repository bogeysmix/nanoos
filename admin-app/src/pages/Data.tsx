import { useState } from 'react';
import { api, Button, Empty, ErrorNote, formatDateTime, Loadable, useAction, useFetch, type DataCatalog, type DataSource, type DataTable, type IngestRunList, type Inventory as Held, type QueryResult } from '@nanoos/shared';
import { DataTabs } from './data/DataTabs';
import { Inventory } from './data/Inventory';
import { Rows } from './workspace/Rows';

const SHOWN = 50;

export function Data() {
  const held = useFetch<Held>('/admin/inventory');
  const { data, loading, error } = useFetch<DataCatalog>('/admin/data');
  const runs = useFetch<IngestRunList>('/admin/ingest-runs');
  return (
    <main className="page">
      <h1>Data</h1>
      <DataTabs />
      <Loadable loading={held.loading} error={held.error}>{held.data && <Inventory held={held.data} />}</Loadable>
      <div>
        <h2>Tables</h2>
        <p className="muted">The same data as the AI in the workspace reads it. Times are UTC.</p>
      </div>
      <Loadable loading={loading} error={error}>
        {data?.sources.map((source) => <Source key={source.id} source={source} run={runs.data?.runs.find((run) => run.source === source.id)} />)}
      </Loadable>
    </main>
  );
}

function Source({ source, run }: { source: DataSource; run?: IngestRunList['runs'][number] }) {
  const [table, setTable] = useState<DataTable | null>(null);
  return (
    <section className="card">
      <div>
        <h3>{source.title}</h3>
        <p>{source.measures}</p>
      </div>
      <p className="muted">
        {source.items.length > 0 && `${source.items.map((item) => item.name).join(', ')}. `}
        {source.newestDataAt && `Newest data ${formatDateTime(source.newestDataAt)}. `}
        {run && `Last collected ${formatDateTime(run.startedAt)}${run.status === 'ok' ? '' : ', with problems'}. `}
        {source.provider && <>From {source.url ? <a href={source.url} target="_blank" rel="noopener noreferrer">{source.provider}</a> : source.provider}.</>}
      </p>
      {source.caveats && <p className="notice">{source.caveats}</p>}
      <div className="data-tables">
        {source.tables.map((one) => <Button key={one.name} aria-expanded={table?.name === one.name} onClick={() => setTable(table?.name === one.name ? null : one)}>{one.name}</Button>)}
      </div>
      {table && <Table key={table.name} table={table} />}
    </section>
  );
}

function Table({ table }: { table: DataTable }) {
  const { data, loading, error } = useFetch<QueryResult>(`/admin/data/${table.name}`);
  const saving = useAction();
  const rows = data?.rows ?? [];
  const save = () => saving.run(async () => {
    const got = await api.get<QueryResult>(`/admin/data/${table.name}`);
    const cell = (value: unknown) => {
      const text = value === null ? '' : String(value);
      return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
    };
    const csv = [got.columns ?? [], ...(got.rows ?? [])].map((row) => row.map(cell).join(',')).join('\n');
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: `${table.name}.csv` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
  return (
    <>
      {table.about && <p className="muted">{table.about}</p>}
      <dl className="data-columns">{table.columns.filter((name) => table.meanings[name]).map((name) => <div key={name}><dt>{name}</dt><dd>{table.meanings[name]}</dd></div>)}</dl>
      <Loadable loading={loading} error={error}>
        {rows.length ? <Rows columns={data?.columns ?? []} rows={rows.slice(0, SHOWN)} /> : <Empty>This table is empty.</Empty>}
        <p className="data-foot">
          <span className="muted">The first {Math.min(SHOWN, rows.length)} of {rows.length.toLocaleString()}{data?.more && ' or more'} rows.</span>
          <Button onClick={save} disabled={saving.busy || !rows.length}>Download CSV{data?.more && ` (first ${rows.length.toLocaleString()} rows)`}</Button>
        </p>
        {saving.error && <ErrorNote>{saving.error}</ErrorNote>}
      </Loadable>
    </>
  );
}
