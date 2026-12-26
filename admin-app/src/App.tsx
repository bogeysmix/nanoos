import { lazy, Suspense } from 'react';
import { Navigate, NavLink, Route, Routes } from 'react-router';
import { Button, CoBrand } from '@nanoos/shared';
import { useAuth } from '@nanoos/shared/auth';
import { Audit } from './pages/Audit';
import { Data } from './pages/Data';
import { Dashboard } from './pages/Dashboard';
import { Interview } from './pages/Interview';
import { Interviews } from './pages/Interviews';
import { Users } from './pages/Users';

// Loaded when it is opened, so the rest of the console stays light on a phone.
const Workspaces = lazy(() => import('./pages/workspace/Workspaces').then((page) => ({ default: page.Workspaces })));

export function App() {
  const { me, signOut } = useAuth();
  return (
    <div className="console">
      <CoBrand />
      <div className="console-body">
        <aside className="side">
          <nav aria-label="Main">
            <NavLink to="/" end>Overview</NavLink>
            <NavLink to="/workspace">Workspace</NavLink>
            <NavLink to="/data">Data</NavLink>
            <NavLink to="/interview">Interview</NavLink>
            <NavLink to="/users">Users</NavLink>
            <NavLink to="/audit">Audit log</NavLink>
          </nav>
          <div className="side-foot">
            <strong>{me.name}</strong>
            <Button onClick={signOut}>Sign out</Button>
          </div>
        </aside>
        <Suspense fallback={<p className="empty page">Loading…</p>}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/workspace/:workspaceId?" element={<Workspaces />} />
          <Route path="/data" element={<Data />} />
          <Route path="/interview" element={<Interviews />} />
          <Route path="/interview/:interviewId" element={<Interview />} />
          <Route path="/users" element={<Users />} />
          <Route path="/audit" element={<Audit />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </div>
    </div>
  );
}
