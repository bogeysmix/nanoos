import { NavLink } from 'react-router';

export function DataTabs() {
  return (
    <nav className="data-tabs" aria-label="Data">
      <NavLink to="/data" end>What we have</NavLink>
      <NavLink to="/data/network">How it connects</NavLink>
      <NavLink to="/data/files/">Browse files</NavLink>
    </nav>
  );
}
