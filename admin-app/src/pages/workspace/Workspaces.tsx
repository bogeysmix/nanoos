import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { api, Button, ErrorNote, Loadable, useAction, useFetch, type WorkspaceList, type WorkspaceView } from '@nanoos/shared';
import { useAuth } from '@nanoos/shared/auth';
import { Workspace } from './Workspace';

type Listed = WorkspaceList['workspaces'][number];

/** The workspaces as tabs, and the one that is open under them. */
export function Workspaces() {
  const { workspaceId } = useParams();
  const { me } = useAuth();
  const go = useNavigate();
  const list = useFetch<WorkspaceList>('/admin/workspaces');
  const making = useAction();
  const [seeAway, setSeeAway] = useState(false);
  const mine = (row: Listed) => row.userId === me.userId;
  const all = list.data?.workspaces ?? [];
  // The tabs keep still while you work: oldest first, whatever was changed last.
  const shown = all.filter((row) => row.workspaceId === workspaceId || (mine(row) && (!row.archived || seeAway)))
    .sort((a, b) => a.workspaceId.localeCompare(b.workspaceId));
  const others = all.filter((row) => !mine(row) && !row.archived);
  const latest = all.find((row) => mine(row) && !row.archived);

  const make = () => making.run(async () => {
    const made = await api.post<WorkspaceView>('/admin/workspaces');
    list.reload();
    go(`/workspace/${made.workspaceId}`);
  });

  useEffect(() => {
    if (!workspaceId && latest) go(`/workspace/${latest.workspaceId}`, { replace: true });
  }, [workspaceId, latest, go]);
  const tabs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    tabs.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [workspaceId, shown.length]);
  const reload = list.reload;
  const onChanged = useCallback(() => reload(), [reload]);

  return (
    <main className="ws">
      <h1 className="visually-hidden">Data workspace</h1>
      <Loadable loading={list.loading} error={list.data ? null : list.error}>
        <nav className="ws-tabs" aria-label="Workspaces">
          <div className="ws-tabs-row" ref={tabs}>
            {shown.map((row) => (
              <button key={row.workspaceId} type="button" aria-current={row.workspaceId === workspaceId ? 'page' : undefined}
                className={row.archived ? 'away' : ''} onClick={() => go(`/workspace/${row.workspaceId}`)}>
                {row.title}{!mine(row) && <small> by {row.personName}</small>}
              </button>
            ))}
          </div>
          <Button onClick={make} disabled={making.busy} aria-label="New workspace">New<span className="ws-wide"> workspace</span></Button>
          {(others.length > 0 || all.some((row) => mine(row) && row.archived)) && (
            <details className="ws-more">
              <summary>More</summary>
              <div>
                {all.some((row) => mine(row) && row.archived) && (
                  <label><input type="checkbox" checked={seeAway} onChange={(e) => setSeeAway(e.target.checked)} /> Show the ones I put away</label>
                )}
                {others.length > 0 && <strong>By other people</strong>}
                {others.map((row) => <button key={row.workspaceId} type="button" onClick={() => go(`/workspace/${row.workspaceId}`)}>{row.title} <small>{row.personName}</small></button>)}
              </div>
            </details>
          )}
        </nav>
        {making.error && <ErrorNote>{making.error}</ErrorNote>}
        {workspaceId && list.data ? <Workspace key={workspaceId} workspaceId={workspaceId} models={list.data.models} onChanged={onChanged} />
          : !latest && (
            <section className="ws-first">
              <h2>Ask the ocean data anything</h2>
              <p>Ask in plain words and get answers from the tide gauges, the mooring and the gliders. When something is worth
                keeping, ask for it on the dashboard and keep changing it until it is right.</p>
              <Button variant="primary" onClick={make} disabled={making.busy}>Start a workspace</Button>
            </section>
          )}
      </Loadable>
    </main>
  );
}
