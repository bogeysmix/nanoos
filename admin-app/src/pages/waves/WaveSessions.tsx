import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Empty, formatDateTime, Loadable, photoUrl, Pill, useFetch, type CameraDesk, type WaveSessionList, type WaveSessionRow } from '@nanoos/shared';
import { UnitsProvider, UnitsSwitch, useUnits } from '../../../../public-app/src/units';
import './waves.css';

const LOOK_AGAIN = 20_000;

export const WaveSessions = () => <UnitsProvider><Sessions /></UnitsProvider>;

/** Every recorded session of traced waves, newest first. */
function Sessions() {
  const { data, loading, error, reload } = useFetch<WaveSessionList>('/admin/wave-sessions');
  const desk = useFetch<CameraDesk>('/admin/cameras');
  const [camera, setCamera] = useState<string | null>(null);
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) reload(); }, LOOK_AGAIN); // a visitor can start one at any time
    return () => clearInterval(timer);
  }, [reload]);

  const sessions = data?.sessions ?? [];
  const names = [...new Map(sessions.map((one) => [one.camera, one.cameraName]))];
  const shown = sessions.filter((one) => !camera || one.camera === camera);
  const photo = (id: string) => desk.data?.cameras.find((state) => state.camera.id === id)?.camera.photo?.small;
  const total = (count: (one: WaveSessionRow) => number) => shown.reduce((sum, one) => sum + count(one), 0);
  return (
    <main className="page">
      <div className="waves-head">
        <h1>Wave tracking</h1>
        <UnitsSwitch />
      </div>
      <p className="muted prose">Visitors on the public cameras page record these, up to 30 minutes at a time. Heights and speeds are estimates from the video. Video is deleted after 30 days, and the numbers stay.</p>
      <Loadable loading={loading} error={data ? null : error}>
        {sessions.length ? (
          <>
            <dl className="waves-totals">
              <div><dd>{shown.length.toLocaleString('en-US')}</dd><dt>{shown.length === 1 ? 'session' : 'sessions'}</dt></div>
              <div><dd>{(total((one) => one.seconds) / 3600).toFixed(1)}</dd><dt>hours of watching</dt></div>
              <div><dd>{shown.filter((one) => one.running).length}</dd><dt>running now</dt></div>
            </dl>
            {names.length > 1 && (
              <div className="waves-filter" role="group" aria-label="Camera">
                <button type="button" aria-pressed={!camera} onClick={() => setCamera(null)}>All beaches</button>
                {names.map(([id, name]) => <button key={id} type="button" aria-pressed={camera === id} onClick={() => setCamera(id)}>{name}</button>)}
              </div>
            )}
            <ul className="waves-list">{shown.map((one) => <Tile key={one.sessionId} session={one} photo={photo(one.camera)} />)}</ul>
          </>
        ) : <Empty>No sessions yet. The first one appears here as soon as a visitor starts recording at a live camera.</Empty>}
      </Loadable>
    </main>
  );
}

export const minutes = (seconds: number) => (seconds < 60 ? 'Under a minute' : `${Math.round(seconds / 60)} min`);

function Tile({ session, photo }: { session: WaveSessionRow; photo?: string }) {
  const units = useUnits();
  const { height, speed, between } = session.summary;
  return (
    <li>
      <Link to={`/waves/${session.sessionId}`}>
        <span className="waves-cover">{photo && <img src={photoUrl(photo)} crossOrigin="anonymous" alt="" loading="lazy" />}{session.running && <Pill tone="danger">Recording now</Pill>}</span>
        <strong>{session.cameraName}</strong>
        <span className="muted">{formatDateTime(session.startedAt)}, {minutes(session.seconds)}{session.filmed ? '' : ', numbers only'}</span>
        <span className="waves-numbers">
          <span><b>{height == null ? '–' : `~${units.formatWave(height)}`}</b> height</span>
          <span><b>{speed == null ? '–' : `~${units.formatWind(speed)}`}</b> speed</span>
          <span><b>{between == null ? '–' : `${Math.round(between)} s`}</b> between</span>
        </span>
      </Link>
    </li>
  );
}
