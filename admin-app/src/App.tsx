import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router';
import { Button, CoBrand } from '@nanoos/shared';
import { useAuth } from '@nanoos/shared/auth';
import { Audit } from './pages/Audit';
import { CameraDeskPage } from './pages/cameras/CameraDeskPage';
import { Photos } from './pages/cameras/Photos';
import { LineUp } from './pages/cameras/LineUp';
import { Costs } from './pages/Costs';
import { Data } from './pages/Data';
import { Dashboard } from './pages/Dashboard';
import { Interview } from './pages/Interview';
import { Interviews } from './pages/Interviews';
import { People } from './pages/People';
import { Todos } from './pages/Todos';
import { Requests } from './pages/Requests';
import { Viewer } from './pages/share/Viewer';

// Loaded when they are opened, so the rest of the console stays light on a phone.
const Workspaces = lazy(() => import('./pages/workspace/Workspaces').then((page) => ({ default: page.Workspaces })));
const HallOfFame = lazy(() => import('./pages/fame/HallOfFame').then((page) => ({ default: page.HallOfFame })));
const Files = lazy(() => import('./pages/data/Files').then((page) => ({ default: page.Files })));
const Network = lazy(() => import('./pages/data/Network').then((page) => ({ default: page.Network })));
const WaveSessions = lazy(() => import('./pages/waves/WaveSessions').then((page) => ({ default: page.WaveSessions })));
const WaveSession = lazy(() => import('./pages/waves/WaveSession').then((page) => ({ default: page.WaveSession })));

const PAGES = [
  { to: '/', name: 'Overview' },
  { to: '/workspace', name: 'Workspace' },
  { to: '/data', name: 'Data' },
  { to: '/cameras', name: 'Camera photos' },
  { to: '/waves', name: 'Wave tracking' },
  { to: '/hall-of-fame', name: 'Hall of fame' },
  { to: '/interview', name: 'Interview' },
  { to: '/todo', name: 'To-do' },
  { to: '/requests', name: 'Requests' },
  { to: '/costs', name: 'Costs' },
  { to: '/people', name: 'People' },
  { to: '/audit', name: 'Audit log' },
];

export function App() {
  const { me } = useAuth();
  return me.role === 'admin' ? <Console /> : <Viewer />;
}

function Console() {
  return (
    <div className="console">
      <CoBrand />
      <div className="console-body">
        <Menu />
        <Suspense fallback={<p className="empty page">Loading…</p>}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/workspace/:workspaceId?" element={<Workspaces />} />
          <Route path="/data" element={<Data />} />
          <Route path="/data/network" element={<Network />} />
          <Route path="/data/files/*" element={<Files />} />
          <Route path="/cameras" element={<CameraDeskPage />} />
          <Route path="/cameras/photos" element={<Photos />} />
          <Route path="/cameras/compare" element={<LineUp />} />
          <Route path="/hall-of-fame" element={<HallOfFame />} />
          <Route path="/waves" element={<WaveSessions />} />
          <Route path="/waves/:sessionId" element={<WaveSession />} />
          <Route path="/interview" element={<Interviews />} />
          <Route path="/interview/:interviewId" element={<Interview />} />
          <Route path="/todo" element={<Todos />} />
          <Route path="/requests" element={<Requests />} />
          <Route path="/costs" element={<Costs />} />
          <Route path="/people" element={<People />} />
          <Route path="/audit" element={<Audit />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </div>
    </div>
  );
}

/** Beside the page on a computer, across the top on a tablet, and behind one button on a phone. */
function Menu() {
  const { me, signOut } = useAuth();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false); // only a phone has it closed
  useEffect(() => setOpen(false), [pathname]);
  const here = PAGES.findLast(({ to }) => pathname === to || pathname.startsWith(`${to}/`));
  return (
    <aside className="side" data-open={open}>
      <button type="button" className="side-open" aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 18 18" aria-hidden="true"><path d={open ? 'M3 3l12 12M15 3L3 15' : 'M2 4h14M2 9h14M2 14h14'} /></svg>
        Menu{here && <span>{here.name}</span>}
      </button>
      <nav aria-label="Main" id="menu">
        {PAGES.map(({ to, name }) => <NavLink key={to} to={to} end={to === '/'} onClick={() => setOpen(false)}>{name}</NavLink>)}
      </nav>
      <div className="side-foot">
        <strong>{me.name}</strong>
        <Button onClick={signOut}>Sign out</Button>
      </div>
    </aside>
  );
}
