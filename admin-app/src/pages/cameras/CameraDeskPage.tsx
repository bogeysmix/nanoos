import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  api, Button, Card, ErrorNote, Field, formatDateTime, Loadable, photoTime, photoTimeShort, photoUrl, Pill, useAction, useFetch,
  type CameraDesk, type CameraPatch, type CameraState, type PastPhotos,
} from '@nanoos/shared';
import { CamerasPage } from './Frame';

const LOOK_AGAIN = 30_000;

export function CameraDeskPage() {
  const { data, loading, error, reload } = useFetch<CameraDesk>('/admin/cameras');
  const action = useAction();
  const running = !!data?.past && !data.past.finishedAt;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(reload, LOOK_AGAIN);
    return () => clearInterval(timer);
  }, [running, reload]);

  const change = async (state: CameraState, patch: CameraPatch) => {
    if (await action.run(() => api.patch(`/admin/cameras/${state.camera.id}`, patch))) reload();
  };
  return (
    <CamerasPage>
      <p className="muted prose">We keep one photo from every camera each hour of daylight. A beach camera’s comes from its live video, a buoy’s from NOAA.</p>
      <Loadable loading={loading} error={data ? null : error}>
        {data && (
          <>
            <Past desk={data} onChanged={reload} />
            {action.error && <ErrorNote>{action.error}</ErrorNote>}
            {(['beach', 'buoy'] as const).map((kind) => (
              <Card key={kind} title={kind === 'beach' ? 'Beach cameras' : 'Buoy cameras'}>
                <div className="table-wrap">
                  <table className="desk">
                    <thead><tr><th>Camera</th><th>Newest photo</th><th>Collect</th><th>On the public site</th></tr></thead>
                    <tbody>
                      {data.cameras.filter((state) => state.camera.kind === kind).map((state) => <Row key={state.camera.id} state={state} busy={action.busy} onChange={(patch) => change(state, patch)} />)}
                    </tbody>
                  </table>
                </div>
              </Card>
            ))}
          </>
        )}
      </Loadable>
    </CamerasPage>
  );
}

function Row({ state, busy, onChange }: { state: CameraState; busy: boolean; onChange: (patch: CameraPatch) => void }) {
  const { camera } = state;
  return (
    <tr>
      <td data-label="Camera"><span className="person"><strong>{camera.name}</strong>{state.problem && <small className="muted">{state.problem}</small>}</span></td>
      <td data-label="Newest photo">
        {camera.photo ? (
          <Link className="desk-newest" to={`/cameras/photos?camera=${camera.id}`}>
            <img src={photoUrl(camera.photo.small)} crossOrigin="anonymous" alt="" loading="lazy" />
            <span>{photoTimeShort(camera.photo.at)}</span>
          </Link>
        ) : <span className="muted">{state.triedAt ? 'None yet' : 'Not tried yet'}</span>}
      </td>
      <td data-label="Collect"><Switch label={`Collect from ${camera.name}`} on={state.collect} busy={busy} onSwitch={(collect) => onChange({ collect })} /></td>
      <td data-label="On the public site"><Switch label={`Show ${camera.name} on the public site`} on={state.listed} busy={busy} onSwitch={(listed) => onChange({ listed })} /></td>
    </tr>
  );
}

function Switch({ label, on, busy, onSwitch }: { label: string; on: boolean; busy: boolean; onSwitch: (on: boolean) => void }) {
  return <button type="button" className="switch" role="switch" aria-checked={on} aria-label={label} disabled={busy} onClick={() => onSwitch(!on)}><i />{on ? 'On' : 'Off'}</button>;
}

/** The token that opens WebCOOS's archive, and how far fetching from it is. */
function Past({ desk, onChanged }: { desk: CameraDesk; onChanged: () => void }) {
  const [token, setToken] = useState('');
  const [replacing, setReplacing] = useState(false);
  const action = useAction();
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!(await action.run(() => api.post('/admin/camera-token', { token: token.trim() })))) return;
    setToken('');
    setReplacing(false);
    onChanged();
  };
  const begin = async () => { if (await action.run(() => api.post('/admin/past-photos'))) onChanged(); };
  const { past, tokenAt } = desk;
  return (
    <Card title="Past beach photos">
      <p className="prose">WebCOOS keeps a photo of its beaches for every minute, from March 2025 at the oldest camera. With an access token we copy one for each hour of daylight. NOAA keeps its buoy pictures for about three days, so those have no past to fetch.</p>
      {(!tokenAt || replacing) ? (
        <form className="token" onSubmit={save}>
          <Field label="WebCOOS access token" hint="From your profile page on webcoos.org. It is stored encrypted and never shown again.">
            <input type="password" value={token} onChange={(event) => setToken(event.target.value)} autoComplete="off" spellCheck={false} required minLength={8} maxLength={300} />
          </Field>
          <div className="token-actions">
            <Button type="submit" variant="primary" disabled={action.busy}>{action.busy ? 'Checking…' : 'Save token'}</Button>
            {replacing && <Button variant="quiet" onClick={() => setReplacing(false)}>Cancel</Button>}
          </div>
        </form>
      ) : (
        <div className="token-actions">
          <Button variant="primary" disabled={action.busy || (!!past && !past.finishedAt && !past.problem)} onClick={begin}>{past ? 'Get past photos again' : 'Get past photos'}</Button>
          <Button onClick={() => setReplacing(true)}>Replace the token</Button>
          <span className="muted">Token saved {formatDateTime(tokenAt)}</span>
        </div>
      )}
      {action.error && <ErrorNote>{action.error}</ErrorNote>}
      {past && <Progress past={past} names={Object.fromEntries(desk.cameras.map(({ camera }) => [camera.id, camera.name]))} />}
    </Card>
  );
}

function Progress({ past, names }: { past: PastPhotos; names: Record<string, string> }) {
  const parts = Object.entries(past.cameras);
  const saved = parts.reduce((sum, [, part]) => sum + part.saved, 0).toLocaleString('en-US');
  /** It works from the day it was asked for back to where the archive begins. */
  const share = (part: PastPhotos['cameras'][string]) => {
    if (part.done) return 1;
    if (!part.since) return 0;
    const [from, to] = [Date.parse(past.askedAt), Date.parse(part.since)];
    return Math.min(Math.max((from - Date.parse(part.next)) / (from - to || 1), 0), 1);
  };
  return (
    <div className="past" role="status">
      <p><strong>{past.finishedAt ? `Finished ${formatDateTime(past.finishedAt)}.` : 'Fetching. This takes some hours and goes on when you leave this page.'}</strong> {saved} photos saved.</p>
      {past.problem && <p className="notice notice-danger">{past.problem}</p>}
      <ul>
        {parts.map(([id, part]) => (
          <li key={id}>
            <span>{names[id] ?? id}</span>
            <progress max={1} value={share(part)} aria-label={`${names[id] ?? id}, how far`} />
            <small className="muted">{part.saved.toLocaleString('en-US')} photos{part.since && !part.done ? `, back to ${photoTime(part.next)}` : ''}</small>
            {part.problem && <Pill tone="danger">{part.problem}</Pill>}
          </li>
        ))}
      </ul>
    </div>
  );
}
