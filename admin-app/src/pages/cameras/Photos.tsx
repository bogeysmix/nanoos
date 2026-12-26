import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { api, Button, Card, Empty, ErrorNote, Field, Loadable, photoTimeShort, photoUrl, useAction, useFetch, type CameraDesk, type MonthForAdmins, type Photo } from '@nanoos/shared';
import { CameraSelect, CamerasPage, monthLabel } from './Frame';

const AT_ONCE = 50; // the API takes no more in one go (handlers/common/models.py)

export function Photos() {
  const desk = useFetch<CameraDesk>('/admin/cameras');
  const [params, setParams] = useSearchParams();
  const cameras = desk.data?.cameras.map((state) => state.camera) ?? [];
  const camera = cameras.find((one) => one.id === params.get('camera')) ?? cameras.find((one) => one.photo) ?? cameras[0];
  return (
    <CamerasPage>
      <p className="muted prose">Choose photos to take off the public site, such as a dirty lens or a person close by. A hidden photo is kept, and you can show it again.</p>
      <Loadable loading={desk.loading} error={desk.data ? null : desk.error}>
        {camera && (
          <>
            <Field label="Camera"><CameraSelect cameras={cameras} value={camera.id} onChange={(id) => setParams({ camera: id }, { replace: true })} /></Field>
            <Months key={camera.id} camera={camera.id} />
          </>
        )}
      </Loadable>
    </CamerasPage>
  );
}

function Months({ camera }: { camera: string }) {
  const { data, loading, error } = useFetch<{ months: string[] }>(`/admin/cameras/${camera}/months`);
  const [chosen, choose] = useState<string | null>(null);
  const month = chosen ?? data?.months.at(-1);
  return (
    <Loadable loading={loading} error={data ? null : error}>
      {month ? (
        <>
          <Field label="Month"><select value={month} onChange={(event) => choose(event.target.value)}>{[...data!.months].reverse().map((one) => <option key={one} value={one}>{monthLabel(one)}</option>)}</select></Field>
          <Month key={month} camera={camera} month={month} />
        </>
      ) : <Empty>No photos from this camera yet.</Empty>}
    </Loadable>
  );
}

function Month({ camera, month }: { camera: string; month: string }) {
  const { data, loading, error, reload } = useFetch<MonthForAdmins>(`/admin/cameras/${camera}/months/${month}`);
  const action = useAction();
  const move = async (at: string[], hidden: boolean) => {
    if (await action.run(() => api.post(`/admin/cameras/${camera}/hidden`, { at, hidden }))) reload();
  };
  return (
    <Loadable loading={loading} error={data ? null : error}>
      {action.error && <ErrorNote>{action.error}</ErrorNote>}
      {data && <Choose title="On the public site" photos={data.photos} verb="Hide" busy={action.busy} onMove={(at) => move(at, true)} />}
      {data && data.hidden.length > 0 && <Choose title="Hidden" photos={data.hidden} verb="Show again" busy={action.busy} onMove={(at) => move(at, false)} />}
    </Loadable>
  );
}

function Choose({ title, photos, verb, busy, onMove }: { title: string; photos: Photo[]; verb: string; busy: boolean; onMove: (at: string[]) => void }) {
  const [picked, pick] = useState<string[]>([]);
  const chosen = picked.filter((at) => photos.some((photo) => photo.at === at)); // what was moved is no longer chosen
  return (
    <Card title={`${title} (${photos.length})`}>
      <div className="pick-bar">
        <Button variant="primary" disabled={busy || !chosen.length} onClick={() => onMove(chosen)}>{chosen.length ? `${verb} ${chosen.length} ${chosen.length === 1 ? 'photo' : 'photos'}` : verb}</Button>
        {chosen.length > 0 && <Button variant="quiet" onClick={() => pick([])}>Choose none</Button>}
        {chosen.length === AT_ONCE && <span className="muted">That is the most for one go.</span>}
      </div>
      {photos.length ? (
        <ul className="pick">
          {[...photos].reverse().map((photo) => {
            const on = chosen.includes(photo.at);
            return (
              <li key={photo.at}>
                <label data-on={on}>
                  <input type="checkbox" checked={on} disabled={!on && chosen.length >= AT_ONCE} onChange={() => pick(on ? chosen.filter((at) => at !== photo.at) : [...chosen, photo.at])} />
                  {/* A hidden photo comes straight from the bucket, which sends no leave for other sites to read it. */}
                  <img src={photoUrl(photo.small)} alt="" loading="lazy" />
                  <span>{photoTimeShort(photo.at)}</span>
                </label>
                <a href={photoUrl(photo.url)} target="_blank" rel="noreferrer" aria-label={`Open the photo of ${photoTimeShort(photo.at)}`}>Open</a>
              </li>
            );
          })}
        </ul>
      ) : <Empty>None in this month.</Empty>}
    </Card>
  );
}
