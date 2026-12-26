import { Navigate, NavLink, Route, Routes } from 'react-router';
import { Button, CoBrand } from '@nanoos/shared';
import { useAuth } from '@nanoos/shared/auth';
import { Audit } from './pages/Audit';
import { Dashboard } from './pages/Dashboard';
import { Users } from './pages/Users';

export function App() {
  const { me, signOut } = useAuth();
  return (
    <div className="console">
      <CoBrand />
      <div className="console-body">
        <aside className="side">
          <nav aria-label="Main">
            <NavLink to="/" end>Overview</NavLink>
            <NavLink to="/users">Users</NavLink>
            <NavLink to="/audit">Audit log</NavLink>
          </nav>
          <div className="side-foot">
            <strong>{me.name}</strong>
            <Button onClick={signOut}>Sign out</Button>
          </div>
        </aside>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/users" element={<Users />} />
          <Route path="/audit" element={<Audit />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
    </div>
  );
}
