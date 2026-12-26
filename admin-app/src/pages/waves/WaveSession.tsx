import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, Button, Card, Empty, ErrorNote, formatDateTime, Loadable, Pill, useAction, useFetch, type WaveSessionView } from '@nanoos/shared';
import { UnitsProvider, UnitsSwitch, useUnits } from '../../../../public-app/src/units';
import { Replay } from './Replay';
import { minutes } from './WaveSessions';
import { Track, type Point } from './Track';
import './waves.css';

export function WaveSession() {
  const { sessionId } = useParams();
  const { data, loading, error, reload } = useFetch<WaveSessionView>(`/admin/wave-sessions/${sessionId}`);
  return (
    <UnitsProvider>
      <main className="page">
        <Link className="waves-back" to="/waves">All sessions</Link>
        <Loadable loading={loading} error={data ? null : error}>{data && <Session view={data} onReload={reload} />}</Loadable>
      </main>
    </UnitsProvider>
  );
}

function Session({ view, onReload }: { view: WaveSessionView; onReload: () => void }) {
  const units = useUnits();
  const navigate = useNavigate();
  const action = useAction();
  const [sure, setSure] = useState(false);
  const { session, waves, samples, playlist } = view;
  const { summary } = session;
  const points = (read: (row: { height?: number | null; speed?: number | null }) => number | null | undefined): Point[] =>
    waves.flatMap((wave) => { const value = read(wave); return value == null ? [] : [{ second: wave.second, value }]; });
  const remove = async () => { if (await action.run(() => api.post(`/admin/wave-sessions/${session.sessionId}/removal`))) navigate('/waves'); };
  const span = Math.max(60, session.seconds);
  const facts: [string, string][] = [
    ['Wave height, highest third', summary.height == null ? '–' : `~${units.formatWave(summary.height)}`],
    ['Speed toward the beach', summary.speed == null ? '–' : `~${units.formatWind(summary.speed)}`],
    ['Between breaking waves', summary.between == null ? '–' : `${Math.round(summary.between)} s`],
    ['White water', summary.white == null ? '–' : `${Math.round(summary.white * 100)}%`],
    ['Waves traced', waves.length.toLocaleString('en-US')],
    ['Browsers that took part', String(session.helpers)],
  ];
  return (
    <>
      <div className="waves-head">
        <div>
          <h1>{session.cameraName}</h1>
          <p className="muted">{formatDateTime(session.startedAt)}, {minutes(session.seconds)} {session.running && <Pill tone="danger">Recording now</Pill>}</p>
        </div>
        <UnitsSwitch />
      </div>
      {playlist
        ? <Replay key={session.running ? view.videoSeconds : 'kept'} view={view} playlist={playlist} />
        : <Card><Empty>{session.running && session.filmed ? 'The first seconds of video are on their way.' : session.filmed ? 'The video of this session is no longer kept. Its numbers are below.' : 'This session kept numbers only, because enough video of this beach had been recorded that day.'}</Empty></Card>}
      {session.running && <Button className="waves-start" onClick={onReload}>Get the newest minutes</Button>}
      <dl className="waves-facts">{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      <Card title="What was recorded">
        <Track title="Height of each wave, estimated" points={points((row) => row.height)} span={span} format={units.formatWave} least={1} />
        <Track title="Speed of each wave, estimated" points={points((row) => row.speed)} span={span} format={units.formatWind} least={3} />
        <Track title="Share of the surf that is white" line points={samples.flatMap((row) => (row.white == null ? [] : [{ second: row.second, value: row.white }]))} span={span} format={(share) => `${Math.round(share * 100)}%`} least={0.1} />
        <p className="muted prose">These numbers were sent by visitors’ browsers while the camera was live, and are not checked against instruments. Times can be up to half a minute later than in the video.</p>
        <div className="waves-actions">
          <Button onClick={() => save(view)}>Save the numbers (CSV)</Button>
          {sure
            ? <><Button variant="primary" disabled={action.busy} onClick={remove}>Delete for good</Button><Button variant="quiet" onClick={() => setSure(false)}>Keep it</Button></>
            : <Button variant="quiet" onClick={() => setSure(true)}>Delete this session</Button>}
        </div>
        {action.error && <ErrorNote>{action.error}</ErrorNote>}
      </Card>
    </>
  );
}

function save({ session, waves }: WaveSessionView) {
  const began = Date.parse(session.startedAt);
  const rows = waves.map((wave) => [new Date(began + wave.second * 1000).toISOString(), session.camera, wave.height ?? '', wave.speed ?? ''].join(','));
  download(new Blob([['time_utc,camera,estimated_height_m,estimated_speed_m_per_s', ...rows].join('\n')], { type: 'text/csv' }), `${session.camera}-${session.startedAt.slice(0, 16).replace(':', '')}.csv`);
}

export function download(blob: Blob, name: string) {
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
