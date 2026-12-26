import { useState, type FormEvent } from 'react';
import {
  api, Button, byDay, Card, Empty, ErrorNote, Field, Loadable, ModePicker, NO_SHIFT, NO_TONE, Overlay, photoTime, photoUrl, useAction, useFetch, ViewPicker,
  type Camera, type CameraDesk, type Comparison, type ComparisonList, type Layer, type Mode, type MonthForAdmins, type NewComparison, type Photo,
} from '@nanoos/shared';
import { CameraSelect, CamerasPage, monthLabel } from './Frame';

const TITLE_LETTERS = 90; // the API holds these two as well (handlers/common/models.py)
const CAPTION_LETTERS = 400;

export function LineUp() {
  const desk = useFetch<CameraDesk>('/admin/cameras');
  const shown = useFetch<ComparisonList>('/admin/comparisons');
  const [chosen, choose] = useState<string | null>(null);
  // Only a camera on the public site can be in a comparison there.
  const cameras = desk.data?.cameras.filter((state) => state.listed && state.camera.photo).map((state) => state.camera) ?? [];
  const camera = cameras.find((one) => one.id === chosen) ?? cameras[0];
  return (
    <CamerasPage>
      <p className="muted prose">Lay any two photos from one camera over each other, line them up, and put the pair on the public Compare page.</p>
      <Loadable loading={desk.loading} error={desk.data ? null : desk.error}>
        {camera ? (
          <>
            <Field label="Camera"><CameraSelect cameras={cameras} value={camera.id} onChange={choose} /></Field>
            <Months key={camera.id} camera={camera} onPublished={shown.reload} />
          </>
        ) : <Empty>No camera on the public site has photos yet.</Empty>}
      </Loadable>
      <Published list={shown.data?.comparisons ?? []} error={shown.data ? null : shown.error} onChanged={shown.reload} />
    </CamerasPage>
  );
}

function Months({ camera, onPublished }: { camera: Camera; onPublished: () => void }) {
  const { data, loading, error } = useFetch<{ months: string[] }>(`/admin/cameras/${camera.id}/months`);
  return (
    <Loadable loading={loading} error={data ? null : error}>
      {data?.months.length ? <Bench camera={camera} months={data.months} onPublished={onPublished} /> : <Empty>No photos from this camera yet.</Empty>}
    </Loadable>
  );
}

/** One side of the pair: a month, and a photo in it. */
function useSide(camera: string, opening: string, end: 'first' | 'last') {
  const [month, setMonth] = useState(opening);
  const [at, setAt] = useState<string | null>(null);
  const { data, error, loading } = useFetch<MonthForAdmins>(`/admin/cameras/${camera}/months/${month}`);
  const photos = data?.photos ?? [];
  const noons = byDay(photos, 12); // it opens on two photos in the same light
  const opened = noons.length ? noons : photos;
  const photo: Photo | undefined = photos.find((one) => one.at === at) ?? opened.at(end === 'first' ? 0 : -1);
  return { month, setMonth, photos, photo, setAt, error, loading };
}

function Bench({ camera, months, onPublished }: { camera: Camera; months: string[]; onPublished: () => void }) {
  const first = useSide(camera.id, months[0]!, 'first');
  const second = useSide(camera.id, months.at(-1)!, 'last');
  const [mode, setMode] = useState<Mode>('slide');
  const [view, setView] = useState(0);
  const [shift, setShift] = useState(NO_SHIFT);
  const [tone, setTone] = useState(NO_TONE);
  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [said, setSaid] = useState(false);
  const action = useAction();
  const layer = (photo?: Photo): Layer => ({ url: photo?.url ?? null, label: photo ? photoTime(photo.at) : '', captioned: true });
  const buoy = camera.kind === 'buoy';

  const publish = async (event: FormEvent) => {
    event.preventDefault();
    setSaid(false);
    const pair: NewComparison = { title: title.trim(), caption: caption.trim(), camera: camera.id, first: first.photo!.at, second: second.photo!.at, mode, view: buoy ? view : 0, shift, tone };
    if (!(await action.run(() => api.post('/admin/comparisons', pair)))) return;
    setTitle('');
    setCaption('');
    setSaid(true);
    onPublished();
  };
  const move = (name: keyof typeof NO_SHIFT) => (value: number) => setShift({ ...shift, [name]: value });
  const light = (name: keyof typeof NO_TONE) => (value: number) => setTone({ ...tone, [name]: value });
  return (
    <>
      <Card>
        <Overlay first={layer(first.photo)} second={layer(second.photo)} mode={mode} view={buoy ? view : null} shift={shift} tone={tone} />
        <div className="line-pickers">
          <ModePicker mode={mode} onMode={setMode} />
          {buoy && <ViewPicker view={view} onView={setView} />}
        </div>
        <div className="line-sides">
          <Side title="First photo" side={first} months={months} />
          <Side title="Second photo" side={second} months={months} />
        </div>
      </Card>
      <Card title="Line up the second photo">
        <p className="muted prose">For when a camera was moved or zoomed between the two. “Difference” makes it easiest to see: move the photo until things that stand still go dark.</p>
        <div className="line-knobs">
          <Knob name="Left and right" value={shift.x} min={-0.5} max={0.5} step={0.001} text={`${(shift.x * 100).toFixed(1)}%`} onValue={move('x')} />
          <Knob name="Up and down" value={shift.y} min={-0.5} max={0.5} step={0.001} text={`${(shift.y * 100).toFixed(1)}%`} onValue={move('y')} />
          <Knob name="Size" value={shift.scale} min={0.5} max={2} step={0.002} text={`${(shift.scale * 100).toFixed(1)}%`} onValue={move('scale')} />
          <Knob name="Turn" value={shift.turn} min={-20} max={20} step={0.1} text={`${shift.turn.toFixed(1)}°`} onValue={move('turn')} />
          <Knob name="Brightness" value={tone.brightness} min={0.4} max={2.5} step={0.01} text={`${Math.round(tone.brightness * 100)}%`} onValue={light('brightness')} />
          <Knob name="Contrast" value={tone.contrast} min={0.4} max={2.5} step={0.01} text={`${Math.round(tone.contrast * 100)}%`} onValue={light('contrast')} />
        </div>
        <div><Button onClick={() => { setShift(NO_SHIFT); setTone(NO_TONE); }}>Back to how it was</Button></div>
      </Card>
      <Card title="Put it on the public site">
        <form className="stack line-publish" onSubmit={publish}>
          <Field label="Title"><input value={title} maxLength={TITLE_LETTERS} onChange={(event) => setTitle(event.target.value)} autoComplete="off" required /></Field>
          <Field label="What to look for (optional)"><textarea value={caption} rows={3} maxLength={CAPTION_LETTERS} onChange={(event) => setCaption(event.target.value)} /></Field>
          <Button type="submit" variant="primary" disabled={action.busy || !first.photo || !second.photo || first.photo.at === second.photo.at}>{action.busy ? 'Publishing…' : 'Publish'}</Button>
        </form>
        {action.error && <ErrorNote>{action.error}</ErrorNote>}
        {said && <p className="notice" role="status">It is published. Visitors see it within a few minutes.</p>}
      </Card>
    </>
  );
}

function Side({ title, side, months }: { title: string; side: ReturnType<typeof useSide>; months: string[] }) {
  const at = side.photos.findIndex((one) => one.at === side.photo?.at);
  const go = (to: number) => side.setAt(side.photos[to]?.at ?? null);
  return (
    <fieldset className="line-side">
      <legend>{title}</legend>
      <select aria-label={`Month of the ${title.toLowerCase()}`} value={side.month} onChange={(event) => { side.setMonth(event.target.value); side.setAt(null); }}>
        {months.map((month) => <option key={month} value={month}>{monthLabel(month)}</option>)}
      </select>
      <div className="line-step">
        <Button aria-label="The photo before" disabled={at <= 0} onClick={() => go(at - 1)}>‹</Button>
        <input type="range" aria-label={title} aria-valuetext={side.photo && photoTime(side.photo.at)} min={0} max={Math.max(side.photos.length - 1, 0)} value={Math.max(at, 0)} disabled={side.photos.length < 2} onChange={(event) => go(Number(event.target.value))} />
        <Button aria-label="The photo after" disabled={at < 0 || at >= side.photos.length - 1} onClick={() => go(at + 1)}>›</Button>
      </div>
      <small className="muted">{side.error ?? (side.photo ? `${photoTime(side.photo.at)}, Pacific` : side.loading ? 'Loading…' : 'Every photo of this month is hidden.')}</small>
    </fieldset>
  );
}

function Knob({ name, value, min, max, step, text, onValue }: { name: string; value: number; min: number; max: number; step: number; text: string; onValue: (value: number) => void }) {
  return (
    <label className="line-knob">
      <span>{name} <b>{text}</b></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onValue(Number(event.target.value))} />
    </label>
  );
}

function Published({ list, error, onChanged }: { list: Comparison[]; error: string | null; onChanged: () => void }) {
  const action = useAction();
  const remove = async (one: Comparison) => { if (await action.run(() => api.post(`/admin/comparisons/${one.id}/removal`))) onChanged(); };
  return (
    <Card title={`On the public site (${list.length})`}>
      {(error ?? action.error) && <ErrorNote>{error ?? action.error}</ErrorNote>}
      {list.length ? (
        <ul className="published">
          {list.map((one) => (
            <li key={one.id}>
              <img src={photoUrl(one.first.small)} crossOrigin="anonymous" alt="" loading="lazy" />
              <img src={photoUrl(one.second.small)} crossOrigin="anonymous" alt="" loading="lazy" />
              <span className="person"><strong>{one.title}</strong><span className="muted">{one.camera.name}: {photoTime(one.first.at)} and {photoTime(one.second.at)}</span></span>
              <Button disabled={action.busy} onClick={() => remove(one)}>Take it off</Button>
            </li>
          ))}
        </ul>
      ) : <Empty>Nothing yet.</Empty>}
    </Card>
  );
}
