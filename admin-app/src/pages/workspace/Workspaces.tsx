import { useCallback, useEffect, useRef, useState } from 'react';
import { NavLink, useNavigate, useParams } from 'react-router';
import { api, Button, ErrorNote, Loadable, useAction, useFetch, type WorkspaceList, type WorkspaceView } from '@nanoos/shared';
import { useAuth } from '@nanoos/shared/auth';
import { WorkspaceCard, type WorkspaceRow } from './Card';
import { Workspace } from './Workspace';

const TABS = 5; // the last ones used stay one click away. The overview has them all.
const SEARCH_FROM = 7; // workspaces, before a box to search them is worth its room

/** The overview of every workspace, or the one that is open under a row of tabs. */
export function Workspaces() {
  const { workspaceId } = useParams();
  const { me } = useAuth();
  const go = useNavigate();
  const list = useFetch<WorkspaceList>('/admin/workspaces');
  const making = useAction();
  const all = list.data?.workspaces ?? [];

  const make = () => making.run(async () => {
    const made = await api.post<WorkspaceView>('/admin/workspaces');
    list.reload();
    go(`/workspace/${made.workspaceId}`);
  });
  const reload = list.reload;
  const onChanged = useCallback(() => reload(), [reload]);
  useEffect(() => {
    if (!workspaceId) reload(); // back on the overview, with what was changed since
  }, [workspaceId, reload]);

  return (
    <main className="ws">
      <h1 className="visually-hidden">Data workspace</h1>
      <Loadable loading={list.loading && !list.data} error={list.data ? null : list.error}>
        {workspaceId && list.data ? (
          <>
            <Tabs all={all} open={workspaceId} userId={me.userId} onMake={make} busy={making.busy} />
            {making.error && <ErrorNote>{making.error}</ErrorNote>}
            <Workspace key={workspaceId} workspaceId={workspaceId} models={list.data.models} onChanged={onChanged} />
          </>
        ) : <Overview all={all} userId={me.userId} onMake={make} busy={making.busy} problem={making.error} />}
      </Loadable>
    </main>
  );
}

function Tabs({ all, open, userId, onMake, busy }: { all: WorkspaceRow[]; open: string; userId: string; onMake: () => void; busy: boolean }) {
  const recent = all.filter((row) => row.userId === userId && !row.archived).slice(0, TABS);
  const now = all.find((row) => row.workspaceId === open);
  // They keep still while you work: oldest first, whatever was changed last.
  const shown = (now && !recent.includes(now) ? [...recent.slice(0, TABS - 1), now] : recent).sort((a, b) => a.workspaceId.localeCompare(b.workspaceId));
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    row.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [open, shown.length]);
  return (
    <nav className="ws-tabs" aria-label="Workspaces">
      <NavLink className="ws-all" to="/workspace" end>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1 1h6v6H1zM9 1h6v6H9zM1 9h6v6H1zM9 9h6v6H9z" /></svg><span>All<span className="ws-wide"> workspaces</span></span>
      </NavLink>
      <div className="ws-tabs-row" ref={row}>
        {shown.map((tab) => (
          <NavLink key={tab.workspaceId} to={`/workspace/${tab.workspaceId}`} className={tab.archived ? 'away' : ''}>
            {tab.title}{tab.userId !== userId && <small> by {tab.personName}</small>}
          </NavLink>
        ))}
      </div>
      <Button onClick={onMake} disabled={busy} aria-label="New workspace">New<span className="ws-wide"> workspace</span></Button>
    </nav>
  );
}

function Overview({ all, userId, onMake, busy, problem }: { all: WorkspaceRow[]; userId: string; onMake: () => void; busy: boolean; problem: string | null }) {
  const [find, setFind] = useState('');
  const wanted = find.trim().toLowerCase();
  const found = all.filter((row) => `${row.title} ${row.personName}`.toLowerCase().includes(wanted));
  const [mine, others] = [found.filter((row) => row.userId === userId), found.filter((row) => row.userId !== userId && !row.archived)];
  const [out, away] = [mine.filter((row) => !row.archived), mine.filter((row) => row.archived)];
  const cards = (rows: WorkspaceRow[], by = false) => (
    <ul className="ws-cards">{rows.map((row) => <li key={row.workspaceId}><WorkspaceCard row={row} to={`/workspace/${row.workspaceId}`} by={by} /></li>)}</ul>
  );
  if (!all.length) {
    return (
      <section className="ws-first">
        <h2>Ask the ocean data anything</h2>
        <p>Ask in plain words and get answers from the tide gauges, the buoys, the gliders and the sea surface maps. When something
          is worth keeping, ask for it on the dashboard and keep changing it until it is right.</p>
        {problem && <ErrorNote>{problem}</ErrorNote>}
        <Button variant="primary" onClick={onMake} disabled={busy}>Start a workspace</Button>
      </section>
    );
  }
  return (
    <div className="ws-overview">
      <header>
        <h2>Workspaces</h2>
        {all.length >= SEARCH_FROM && <input type="search" aria-label="Search workspaces" placeholder="Search by name" value={find} onChange={(e) => setFind(e.target.value)} />}
        <Button variant="primary" onClick={onMake} disabled={busy}>New workspace</Button>
      </header>
      {problem && <ErrorNote>{problem}</ErrorNote>}
      {wanted && !found.length && <p className="muted">No workspace is called that.</p>}
      {out.length > 0 && cards(out)}
      {others.length > 0 && <section><h3 className="ws-heading">By other people</h3>{cards(others, true)}</section>}
      {away.length > 0 && <details open={wanted ? true : undefined}><summary className="ws-heading">Put away ({away.length})</summary>{cards(away)}</details>}
    </div>
  );
}
