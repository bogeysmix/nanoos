import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  byDay, hourName, Loadable, ModePicker, monthName, nearestHour, onTheCoast, openingPair, Overlay, photoTime, photoUrl, useAverage, useFetch, ViewPicker,
  type Camera, type CameraList, type CameraMonths, type Comparison, type ComparisonList, type Layer, type Mode, type MonthOfPhotos, type Photo,
} from '@nanoos/shared';
import { alongTheCoast, STATES } from '../cameras/hops';
import '../home.css';
import '../cameras.css';

const STEP = 550; // ms a day, when a month is played

export function Compare() {
  const list = useFetch<CameraList>('/public/cameras');
  const cameras = useMemo(() => alongTheCoast((list.data?.cameras ?? []).filter((c) => c.photo)), [list.data]);
  const [params, setParams] = useSearchParams();
  const camera = cameras.find((c) => c.id === params.get('camera')) ?? cameras.find((c) => c.kind === 'beach') ?? cameras[0];
  useEffect(() => { scrollTo(0, 0); }, []);
  return (
    <div className="deck compare">
      <section className="cams-head">
        <h1>The same place, another time</h1>
        <Link className="compare-back" to={camera ? `/cameras?camera=${camera.id}` : '/cameras'}>Back to the cameras</Link>
      </section>
      <p className="cams-now">Lay two photos from one camera over each other to see what the sea has moved. We keep a photo from every camera each hour of daylight, so there is more to compare every month.</p>
      {camera ? (
        <div className="compare-body">
          <label className="compare-camera">Camera
            <select value={camera.id} onChange={(event) => setParams({ camera: event.target.value }, { replace: true, preventScrollReset: true })}>
              {(['beach', 'buoy'] as const).map((kind) => (
                <optgroup key={kind} label={kind === 'beach' ? 'Beaches' : 'Buoys at sea'}>
                  {cameras.filter((c) => c.kind === kind).map((c) => <option key={c.id} value={c.id}>{c.name}, {STATES[c.state] ?? c.state}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          <Years key={camera.id} camera={camera} />
          <Featured />
        </div>
      ) : <div className="deck-note"><Loadable loading={list.loading} error={list.error}><p>No photos have been kept yet.</p></Loadable></div>}
    </div>
  );
}

function Years({ camera }: { camera: Camera }) {
  const { data, loading, error } = useFetch<CameraMonths>(`/public/cameras/${camera.id}/months`);
  const [chosen, choose] = useState<string | null>(null);
  const months = data?.months ?? [];
  const pair = openingPair(months, chosen);
  if (!pair) return <Loadable loading={loading} error={error}><p>This camera has no photos yet.</p></Loadable>;
  return <Bench key={pair.month} camera={camera} months={months} month={pair.month} opening={pair} onMonth={choose} />;
}

/** One calendar month, two years of it. */
function Bench({ camera, months, month, opening, onMonth }: {
  camera: Camera; months: string[]; month: string; opening: { first: string; second: string }; onMonth: (month: string) => void;
}) {
  const [years, setYears] = useState<[string, string]>([opening.first, opening.second]);
  const [mode, setMode] = useState<Mode>('slide');
  const [view, setView] = useState(0);
  const [wanted, setHour] = useState(12);
  const [days, setDays] = useState<[number, number]>([0, Infinity]); // the place of a photo in its month. Infinity is the last
  const [average, setAverage] = useState(false);
  const [playing, setPlaying] = useState(false);
  const all = [
    useFetch<MonthOfPhotos>(`/public/cameras/${camera.id}/photos/${years[0]}`),
    useFetch<MonthOfPhotos>(`/public/cameras/${camera.id}/photos/${years[1]}`),
  ];
  const photos = all.map((month) => month.data?.photos ?? []) as [Photo[], Photo[]];
  const hours = useMemo(() => [...new Set(photos.flat().map((photo) => onTheCoast(photo.at).hour))].sort((a, b) => a - b), [all[0]!.data, all[1]!.data]);
  const hour = nearestHour(hours, wanted);
  const daily = useMemo(() => photos.map((of) => byDay(of, hour)) as [Photo[], Photo[]], [all[0]!.data, all[1]!.data, hour]);
  const averages = [
    useAverage(daily[0].map((photo) => photo.small), average),
    useAverage(daily[1].map((photo) => photo.small), average && years[0] !== years[1]),
  ];
  const spot = (side: 0 | 1) => Math.min(days[side], Math.max(daily[side].length - 1, 0));
  const same = years[0] === years[1];
  const longest = Math.max(daily[0].length, daily[1].length);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setDays(([a, b]) => {
      const next = Math.max(a, b) + 1;
      return next >= longest ? [0, 0] : [next, next];
    }), STEP);
    return () => clearInterval(timer);
  }, [playing, longest]);

  const layer = (side: 0 | 1): Layer => {
    const photo = daily[side][spot(side)];
    const name = `${monthName(month)} ${years[side].slice(0, 4)}`;
    if (average && !(same && side === 1)) return { url: averages[side]!.url, label: `${name}, ${daily[side].length} photos averaged`, captioned: false };
    if (!photo) return { url: null, label: name, captioned: false };
    return { url: playing ? photo.small : photo.url, label: photoTime(photo.at), captioned: !playing };
  };
  const available = [...new Set(months.map((key) => key.slice(5)))].sort();
  const yearsOf = months.filter((key) => key.slice(5) === month).map((key) => key);
  const working = average && averages.some((one, side) => !(same && side === 1) && !one!.url && one!.total > 0);
  const total = averages[0]!.total + (same ? 0 : averages[1]!.total);

  return (
    <>
      <div className="compare-screen">
        <Overlay first={layer(0)} second={layer(1)} mode={mode} view={camera.kind === 'buoy' ? view : null} />
        {working && <p className="compare-working" role="status">Averaging {averages[0]!.loaded + (same ? 0 : averages[1]!.loaded)} of {total} photos</p>}
      </div>
      <div className="compare-desk">
        <div className="compare-group">
          <h2>How to look</h2>
          <ModePicker mode={mode} onMode={setMode} />
          {camera.kind === 'buoy' && <div className="compare-field"><span>Which of the buoy’s six views</span><ViewPicker view={view} onView={setView} /></div>}
          <label className="compare-check">
            <input type="checkbox" checked={average} onChange={(event) => { setAverage(event.target.checked); setPlaying(false); }} />
            <span>Average the whole month<small>{camera.kind === 'beach' ? 'Moving water blurs away. White bands show where waves break, over the sandbars.' : 'Every photo taken near this hour, blended into one.'}</small></span>
          </label>
        </div>
        <div className="compare-group">
          <h2>Which photos</h2>
          <label className="compare-field"><span>Month</span>
            <select value={month} onChange={(event) => onMonth(event.target.value)}>{available.map((key) => <option key={key} value={key}>{monthName(key)}</option>)}</select>
          </label>
          {hours.length > 1 && (
            <label className="compare-field"><span>Time of day <b>{hourName(hour)}</b></span>
              <input type="range" min={hours[0]} max={hours.at(-1)} value={hour} onChange={(event) => setHour(Number(event.target.value))} />
            </label>
          )}
          {([0, 1] as const).map((side) => (
            <fieldset key={side} className="compare-side">
              <legend>{side === 0 ? 'First photo' : 'Second photo'}</legend>
              {yearsOf.length > 1 && (
                <div className="segments" role="group" aria-label="Year">
                  {yearsOf.map((key) => <button key={key} type="button" aria-pressed={key === years[side]} onClick={() => setYears(side === 0 ? [key, years[1]] : [years[0], key])}>{key.slice(0, 4)}</button>)}
                </div>
              )}
              <input type="range" aria-label={side === 0 ? 'Day of the first photo' : 'Day of the second photo'} min={0} max={Math.max(daily[side].length - 1, 0)} value={spot(side)}
                disabled={(average && !(same && side === 1)) || daily[side].length < 2} aria-valuetext={layer(side).label}
                onChange={(event) => { setPlaying(false); setDays(side === 0 ? [Number(event.target.value), days[1]] : [days[0], Number(event.target.value)]); }} />
              <small>{all[side]!.error ?? (daily[side].length ? layer(side).label : all[side]!.loading ? 'Loading…' : 'No photos near this time of day.')}</small>
            </fieldset>
          ))}
          {!same && !average && longest > 1 && <button type="button" className="compare-play" onClick={() => setPlaying(!playing)}>{playing ? 'Stop' : 'Play both months, day by day'}</button>}
          {yearsOf.length === 1 && <p className="compare-note">Our photos of {monthName(month)} from this camera are all from {years[0].slice(0, 4)} so far. {longest > 1 ? 'Until there is another year, this compares two days of it.' : 'There is only one day of it yet, so come back tomorrow for something to compare.'}</p>}
        </div>
      </div>
      <p className="cams-credit">Photos: {camera.credit}. A camera may have been moved between two photos.</p>
    </>
  );
}

function Featured() {
  const { data } = useFetch<ComparisonList>('/public/comparisons');
  const [open, setOpen] = useState<string | null>(null);
  if (!data?.comparisons.length) return null;
  return (
    <section className="featured">
      <h2>Worth a look</h2>
      <div className="featured-list">
        {data.comparisons.map((one) => <Pair key={one.id} one={one} open={open === one.id} onOpen={() => setOpen(open === one.id ? null : one.id)} />)}
      </div>
    </section>
  );
}

function Pair({ one, open, onOpen }: { one: Comparison; open: boolean; onOpen: () => void }) {
  const layer = (photo: Photo): Layer => ({ url: photo.url, label: photoTime(photo.at), captioned: true });
  return (
    <article data-open={open}>
      {open ? <Overlay first={layer(one.first)} second={layer(one.second)} mode={one.mode} view={one.camera.kind === 'buoy' ? one.view : null} shift={one.shift} tone={one.tone} /> : (
        <button type="button" className="featured-cover" onClick={onOpen} aria-label={`Open ${one.title}`}>
          <img src={photoUrl(one.first.small)} crossOrigin="anonymous" alt="" loading="lazy" />
          <img src={photoUrl(one.second.small)} crossOrigin="anonymous" alt="" loading="lazy" />
        </button>
      )}
      <h3>{one.title}</h3>
      {one.caption && <p>{one.caption}</p>}
      <small>{one.camera.name}, {STATES[one.camera.state] ?? one.camera.state}</small>
      {open && <button type="button" className="compare-play" onClick={onOpen}>Close</button>}
    </article>
  );
}
