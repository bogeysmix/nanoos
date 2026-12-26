import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, ApiError, ErrorNote, type DashboardData, type WorkspaceView } from '@nanoos/shared';
import { Frame } from '../workspace/Frame';

interface Opened { space: WorkspaceView; data: DashboardData | null }

/** The workspace and the data for the same version of its dashboard. Its owner may change it between the two. */
async function open(workspaceId: string): Promise<Opened> {
  const path = `/admin/workspaces/${workspaceId}`;
  for (let tries = 0; tries < 3; tries++) {
    const space = await api.get<WorkspaceView>(path);
    if (!space.dashboard) return { space, data: null };
    const data = await api.get<DashboardData>(`${path}/data`);
    if (data.turnId === space.dashboard.turnId) return { space, data };
  }
  throw new Error('This dashboard is being changed right now. Try again in a minute.');
}

export function SharedWorkspace() {
  const { workspaceId = '' } = useParams();
  const [opened, setOpened] = useState<Opened | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    let current = true;
    setError(null);
    open(workspaceId).then((got) => current && setOpened(got)).catch((err) => {
      if (!current) return;
      const gone = err instanceof ApiError && err.status === 404;
      if (gone) setOpened(null); // it was shared, and is not any more
      setError(gone ? 'This workspace is not shared with you. Ask whoever sent you the link.' : err instanceof Error ? err.message : 'That did not work. Try again.');
    });
    return () => {
      current = false;
    };
  }, [workspaceId, turn]);

  const onShown = useCallback(() => setBroken(false), []);
  const onBroken = useCallback(() => setBroken(true), []);
  const { space, data } = opened ?? {};
  const missing = data ? Object.values(data.results).some((result) => result.problem) : false;

  return (
    <main className="ws shared">
      <header className="ws-bar">
        <Link to="/">All shared with you</Link>
        {space && <h1>{space.title} <small className="muted">by {space.personName}</small></h1>}
        {data && <button type="button" className="ws-link" onClick={() => setTurn((n) => n + 1)}>Refresh data</button>}
      </header>
      <div className="shared-body">
        {error && <ErrorNote>{error}</ErrorNote>}
        {broken && <ErrorNote>This dashboard could not be displayed. Let {space?.personName ?? 'its owner'} know.</ErrorNote>}
        {missing && <ErrorNote>Some of the data could not be read, so parts of this dashboard may be empty.</ErrorNote>}
        {!opened && !error && <p className="empty">Reading the newest data…</p>}
        {space && !space.dashboard && <p className="empty">There is no dashboard here yet. Look again later.</p>}
        {space?.dashboard && data && <Frame dashboard={space.dashboard} data={data} onShown={onShown} onBroken={onBroken} />}
      </div>
    </main>
  );
}
