import { lazy, Suspense } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router';
import { Button, CoBrand, Loadable, SITE_NAME, formatDateTime, useFetch, type WorkspaceList } from '@nanoos/shared';
import { useAuth } from '@nanoos/shared/auth';

// It brings the frame a dashboard runs in, so it is loaded when one is opened.
const SharedWorkspace = lazy(() => import('./SharedWorkspace').then((page) => ({ default: page.SharedWorkspace })));

/** The whole app for somebody who was invited to look. The API gives them nothing more than this shows. */
export function Viewer() {
  const { me, signOut } = useAuth();
  return (
    <div className="viewer">
      <CoBrand />
      <header className="viewer-bar">
        <Link to="/">{SITE_NAME}</Link>
        <div><span className="muted">{me.name}</span><Button onClick={signOut}>Sign out</Button></div>
      </header>
      <Suspense fallback={<p className="empty page">Loading…</p>}>
        <Routes>
          <Route path="/" element={<SharedList />} />
          <Route path="/workspace/:workspaceId" element={<SharedWorkspace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </div>
  );
}

function SharedList() {
  const { data, loading, error } = useFetch<WorkspaceList>('/admin/workspaces');
  return (
    <main className="page">
      <h1>Shared with you</h1>
      <Loadable loading={loading} error={error}>
        {data?.workspaces.length ? (
          <ul className="shared-cards">
            {data.workspaces.map((row) => (
              <li key={row.workspaceId}>
                <Link to={`/workspace/${row.workspaceId}`}>
                  <h2>{row.title}</h2>
                  <p className="muted">By {row.personName}. Changed {formatDateTime(row.updatedAt)}.</p>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="prose">Nothing has been shared with you yet. When somebody shares a workspace, it appears here.</p>
        )}
      </Loadable>
    </main>
  );
}
