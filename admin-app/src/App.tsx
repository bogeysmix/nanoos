import { lazy, Suspense } from 'react';
import { Navigate, NavLink, Route, Routes } from 'react-router';
import { Button, CoBrand } from '@nanoos/shared';
import { useAuth } from '@nanoos/shared/auth';
import { Audit } from './pages/Audit';
import { CameraDeskPage } from './pages/cameras/CameraDeskPage';
import { Photos } from './pages/cameras/Photos';
import { LineUp } from './pages/cameras/LineUp';
import { Data } from './pages/Data';
import { Dashboard } from './pages/Dashboard';
import { Interview } from './pages/Interview';
import { Interviews } from './pages/Interviews';
import { People } from './pages/People';
import { Todos } from './pages/Todos';
import { Viewer } from './pages/share/Viewer';

// Loaded when they are opened, so the rest of the console stays light on a phone.
const Workspaces = lazy(() => import('./pages/workspace/Workspaces').then((page) => ({ default: page.Workspaces })));
const Files = lazy(() => import('./pages/data/Files').then((page) => ({ default: page.Files })));

export function App() {
  const { me } = useAuth();
  return me.role === 'admin' ? <Console /> : <Viewer />;
}

function Console() {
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
            <NavLink to="/cameras">Camera photos</NavLink>
            <NavLink to="/interview">Interview</NavLink>
            <NavLink to="/todo">To-do</NavLink>
            <NavLink to="/people">People</NavLink>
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
          <Route path="/data/files/*" element={<Files />} />
          <Route path="/cameras" element={<CameraDeskPage />} />
          <Route path="/cameras/photos" element={<Photos />} />
          <Route path="/cameras/compare" element={<LineUp />} />
          <Route path="/interview" element={<Interviews />} />
          <Route path="/interview/:interviewId" element={<Interview />} />
          <Route path="/todo" element={<Todos />} />
          <Route path="/people" element={<People />} />
          <Route path="/audit" element={<Audit />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </div>
    </div>
  );
}
