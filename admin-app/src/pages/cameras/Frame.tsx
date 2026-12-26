import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import type { Camera } from '@nanoos/shared';
import '../data/data.css';
import './cameras.css';

export function CamerasPage({ children }: { children: ReactNode }) {
  return (
    <main className="page">
      <h1>Camera photos</h1>
      <nav className="data-tabs" aria-label="Camera photos">
        <NavLink to="/cameras" end>Cameras</NavLink>
        <NavLink to="/cameras/photos">Photos</NavLink>
        <NavLink to="/cameras/compare">Compare and publish</NavLink>
      </nav>
      {children}
    </main>
  );
}

export function CameraSelect({ cameras, value, onChange }: { cameras: Camera[]; value: string; onChange: (id: string) => void }) {
  return (
    <select value={value} onChange={(event) => onChange(event.target.value)}>
      {(['beach', 'buoy'] as const).map((kind) => (
        <optgroup key={kind} label={kind === 'beach' ? 'Beaches' : 'Buoys at sea'}>
          {cameras.filter((camera) => camera.kind === kind).map((camera) => <option key={camera.id} value={camera.id}>{camera.name}</option>)}
        </optgroup>
      ))}
    </select>
  );
}

/** "December 2026" */
export const monthLabel = (month: string) => new Date(`${month}-15T12:00:00Z`).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
