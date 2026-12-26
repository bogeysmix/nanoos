import { Link, NavLink, Route, Routes, useLocation } from 'react-router';
import { CoBrand, NANOOS, SITE_NAME, UW } from '@nanoos/shared';
import { AREAS } from './coast/areas';
import { About } from './pages/About';
import { Cameras } from './pages/Cameras';
import { Home } from './pages/Home';
import { NotFound } from './pages/NotFound';

export function App() {
  const { pathname } = useLocation();
  return (
    <div className="site">
      <header>
        <CoBrand link />
        <div className="site-bar">
          <Link to="/" className="site-name">{SITE_NAME}</Link>
          <nav className="site-nav" aria-label="Main">
            <NavLink to="/" className={() => (AREAS.some((a) => a.path === pathname) ? 'active' : '')}>Conditions</NavLink>
            <NavLink to="/cameras">Cameras</NavLink>
            <NavLink to="/about">About</NavLink>
          </nav>
        </div>
      </header>
      <main>
        <Routes>
          <Route path="/cameras" element={<Cameras />} />
          <Route path="/about" element={<About />} />
          <Route path="/:area?" element={<Home />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <footer className="site-foot">
        <p><a href={NANOOS.url}>{NANOOS.long}</a> and the <a href={UW.url}>{UW.long}</a></p>
        <p>Draft site in development. Not yet an official publication of either organization.</p>
      </footer>
    </div>
  );
}
