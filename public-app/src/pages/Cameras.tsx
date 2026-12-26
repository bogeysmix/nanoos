import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Loadable, useFetch, type BuoyPanel, type Camera, type CameraList, type TideGaugePanel } from '@nanoos/shared';
import type { Footage } from '../cameras/footage';
import { LiveVideo, type Playing } from '../cameras/LiveVideo';
import { nearby, type Reading } from '../cameras/nearby';
import { light } from '../cameras/sun';
import { useFootage } from '../cameras/useFootage';
import { clock, day, dayAndYear, hour, UnitsProvider, UnitsSwitch, useUnits } from '../units';
import '../home.css';
import '../cameras.css';

export const Cameras = () => <UnitsProvider><Coast /></UnitsProvider>;

const STATES: Record<string, string> = { WA: 'Washington', OR: 'Oregon' };

/** People who asked for less motion or less data start the video themselves. */
const asked = () => matchMedia('(prefers-reduced-motion: reduce)').matches || !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;

function useWide() {
  const query = '(min-width: 861px)';
  const [wide, set] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const change = () => set(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  return wide;
}

function Coast() {
  const list = useFetch<CameraList>('/public/cameras');
  const cameras = useMemo(() => (list.data?.cameras ?? []).filter((c) => c.kind === 'beach').sort((a, b) => b.lat - a.lat), [list.data]);
  useEffect(() => { scrollTo(0, 0); }, []); // in braces: some browsers return a promise from it
  return (
    <div className="deck">
      <section className="cams-head">
        <h1>The coast on camera</h1>
        <UnitsSwitch />
      </section>
      {cameras.length ? <Wall cameras={cameras} /> : <div className="deck-note"><Loadable loading={list.loading} error={list.error}>{null}</Loadable></div>}
    </div>
  );
}

/** The page in a sentence. Nothing is said until every camera has answered. */
function summary(cameras: Camera[], found: Record<string, Footage>): string {
  const all = cameras.map((c) => found[c.id]);
  if (all.some((f) => !f)) return 'Asking the cameras what they see…';
  const live = all.filter((f) => f!.status === 'live').length;
  if (live) return `${live} of ${cameras.length} cameras ${live === 1 ? 'is' : 'are'} live.`;
  const newest = Math.max(...all.map((f) => (f!.status === 'recent' ? f!.at! : 0)));
  if (!newest) return 'No camera is sending video at the moment.';
  return `No camera is live at the moment. They stop when it gets dark, so these are the last seconds each one filmed, the newest on ${day(newest)} at ${clock(newest)} Pacific.`;
}

function Wall({ cameras }: { cameras: Camera[] }) {
  const tides = useFetch<TideGaugePanel>('/public/panels/tide-gauges');
  const buoys = useFetch<BuoyPanel>('/public/panels/buoys');
  const [params, setParams] = useSearchParams();
  const wide = useWide();
  const [playing, setPlaying] = useState(() => !asked());
  const [state, setState] = useState<Playing>('waiting');
  const [tries, setTries] = useState(0);
  const now = useNow();
  const found = useFootage(cameras);
  const answered = cameras.every((c) => found[c.id]);

  // Until someone chooses, it is the first live camera from the north, or else the one with the newest video.
  const first = useMemo(() => {
    if (!answered) return undefined;
    const newest = (c: Camera) => (found[c.id]!.status === 'live' ? Infinity : found[c.id]!.at ?? 0);
    return cameras.reduce((a, b) => (newest(b) > newest(a) ? b : a)).id;
  }, [answered]);
  const camera = cameras.find((c) => c.id === (params.get('camera') ?? first)) ?? cameras[0]!;
  const settled = params.has('camera') || answered;
  const footage = settled ? found[camera.id] : undefined;
  const video = useRef<HTMLVideoElement>(null);
  const choose = (id: string) => {
    setParams({ camera: id }, { replace: true, preventScrollReset: true });
    setPlaying(true);
  };
  const sky = light(camera.lat, camera.lon, now);
  const near = nearby(camera, tides.data?.items ?? [], buoys.data?.items ?? [], now);
  const down = footage?.status === 'down';

  return (
    <>
      <p className="cams-now" role="status">{summary(cameras, found)}</p>
      <div className="cams">
        <figure className="cam">
          <div className="cam-screen">
            {footage && !down && (
              <LiveVideo key={`${camera.id} ${tries}`} src={camera.stream!} label={`Video from ${camera.name}`} on={playing}
                loop={footage.status !== 'live'} onState={setState} video={video} />
            )}
            {footage && !down && !playing && <button type="button" className="cam-play" onClick={() => setPlaying(true)}><Triangle />Play the video</button>}
            {(!footage || (!down && playing && state === 'loading')) && <p className="cam-note">Connecting…</p>}
            {down && (
              <div className="cam-note">
                <b>{footage.at === null ? 'This camera isn’t answering' : 'This camera is out of service'}</b>
                {footage.at !== null && <span>Its last video is from {dayAndYear(footage.at)}.</span>}
              </div>
            )}
            {!down && state === 'failed' && (
              <div className="cam-note" role="alert">
                <b>The video could not be played</b>
                <button type="button" onClick={() => { setState('loading'); setTries(tries + 1); }}>Try again</button>
              </div>
            )}
            {footage && !down && state === 'playing' && (
              <>
                <span className="cam-time" data-live={footage.status === 'live'}>{footage.status === 'live' ? 'Live' : `Last video, ${day(footage.at!)}, ${clock(footage.at!)}`}</span>
                <button type="button" className="cam-full" onClick={() => fill(video.current)}>Full screen</button>
              </>
            )}
          </div>
          <figcaption>
            <h2>{camera.name}</h2>
            <p>{STATES[camera.state] ?? camera.state}. {sky.light ? `It is light there until ${clock(sky.until)} Pacific.` : `It is dark there until ${clock(sky.until)} Pacific.`}</p>
            <Nearby near={near} />
          </figcaption>
        </figure>
        <nav className="cams-rail" aria-label="Cameras, from north to south">
          {cameras.map((c) => {
            const here = settled && c.id === camera.id;
            const f = found[c.id];
            return (
              <button key={c.id} type="button" aria-pressed={here} onClick={() => choose(c.id)} data-status={f?.status}>
                <span className="cams-thumb">
                  {here && 'On screen'}
                  {wide && !here && f && f.status !== 'down' && <LiveVideo src={c.stream!} label="" on={playing} loop={f.status !== 'live'} small />}
                </span>
                <span>
                  <b>{c.name}</b>
                  <small>{!f ? 'Connecting…' : f.status === 'live' ? 'Live' : f.at === null ? 'No answer' : f.status === 'recent' ? `${day(f.at)}, ${clock(f.at)}` : `Out since ${day(f.at)}`}</small>
                </span>
              </button>
            );
          })}
        </nav>
      </div>
      <p className="cams-credit">
        Video: {camera.credit}, straight from the camera. <a href={camera.url} target="_blank" rel="noreferrer">This camera on webcoos.org</a> has more about it.
      </p>
    </>
  );
}

/** What the instruments closest to the camera read. They are collected once a day, so each has its time. */
function Nearby({ near }: { near: ReturnType<typeof nearby> }) {
  const units = useUnits();
  const items: [string, Reading | null, (value: number) => string, string][] = [
    ['Waves', near.waves, units.formatWave, 'buoy'],
    ['Water', near.water, units.formatTemperature, 'buoy'],
    ['Against the predicted tide', near.tide, units.formatDifference, 'tide gauge'],
  ];
  if (!items.some(([, reading]) => reading)) return null;
  return (
    <dl className="cam-near">
      {items.map(([name, r, format, kind]) => r && (
        <div key={name}>
          <dt>{name}</dt>
          <dd><b>{format(r.value)}</b><span>{r.name} {kind}, {units.formatDistance(r.km)} away</span><span>{hour(r.at)}</span></dd>
        </div>
      ))}
    </dl>
  );
}

function useNow() {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => set(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** iPhones only let a video fill the screen through their own call. */
function fill(video: (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null) {
  if (video?.requestFullscreen) video.requestFullscreen().catch(() => {});
  else video?.webkitEnterFullscreen?.();
}

const Triangle = () => <svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2 1l11 6-11 6z" /></svg>;
