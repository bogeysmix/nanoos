import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Loadable, photoTime, photoTimeShort, photoUrl, useFetch, type BuoyPanel, type Camera, type CameraList, type MonthOfPhotos, type Photo, type TideGaugePanel } from '@nanoos/shared';
import { CoastMap } from '../cameras/CoastMap';
import type { Footage } from '../cameras/footage';
import { alongTheCoast, elsewhere, hop, STATES, type Hop } from '../cameras/hops';
import { LiveVideo, type Playing } from '../cameras/LiveVideo';
import { nearby, type Reading } from '../cameras/nearby';
import { Panorama } from '../cameras/Panorama';
import { light } from '../cameras/sun';
import { useFootage } from '../cameras/useFootage';
import { WaveReadings } from '../cameras/waves/WaveReadings';
import { HelpRecord } from '../cameras/waves/HelpRecord';
import { useSession } from '../cameras/waves/useSession';
import { useWaves } from '../cameras/waves/useWaves';
import { VIEWS } from '../cameras/waves/views';
import { clock, day, dayAndYear, hour, UnitsProvider, UnitsSwitch, useUnits } from '../units';
import '../home.css';
import '../cameras.css';

export const Cameras = () => <UnitsProvider><Coast /></UnitsProvider>;

const TOUR_STOP = 7000;
const EARLIER_SHOWN = 36;

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** People who asked for less motion or less data start the video themselves. */
const asked = () => calm() || !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;

function Coast() {
  const list = useFetch<CameraList>('/public/cameras');
  const cameras = useMemo(() => alongTheCoast(list.data?.cameras ?? []), [list.data]);
  useEffect(() => { scrollTo(0, 0); }, []); // in braces: some browsers return a promise from it
  return (
    <div className="deck">
      <section className="cams-head">
        <h1>The coast on camera</h1>
        <UnitsSwitch />
      </section>
      {cameras.length ? <Hopper cameras={cameras} /> : <div className="deck-note"><Loadable loading={list.loading} error={list.error}>{null}</Loadable></div>}
    </div>
  );
}

/** The page in a sentence. Nothing is said about the beaches until every camera there has answered. */
function summary(cameras: Camera[], found: Record<string, Footage>): string {
  const beaches = cameras.filter((c) => c.kind === 'beach');
  const buoys = cameras.length - beaches.length;
  const all = beaches.map((c) => found[c.id]);
  const sea = buoys ? ` ${buoys} buoys at sea take a picture all the way round every hour of daylight.` : '';
  if (all.some((f) => !f)) return `Asking the beach cameras what they see…${sea}`;
  const live = all.filter((f) => f!.status === 'live').length;
  if (live) return `${live} of ${beaches.length} beach cameras ${live === 1 ? 'is' : 'are'} live.${sea}`;
  return `No beach camera is live at the moment. They stop when it gets dark, so you see the last seconds each one filmed.${sea}`;
}

function Hopper({ cameras }: { cameras: Camera[] }) {
  const tides = useFetch<TideGaugePanel>('/public/panels/tide-gauges');
  const buoys = useFetch<BuoyPanel>('/public/panels/buoys');
  const [params, setParams] = useSearchParams();
  const beaches = useMemo(() => cameras.filter((c) => c.kind === 'beach'), [cameras]);
  const found = useFootage(beaches);
  const answered = beaches.every((c) => found[c.id]);
  const now = useNow();
  const [touring, setTouring] = useState(false);
  const [move, setMove] = useState<{ from: Camera; hop: Hop } | null>(null);

  // Until someone chooses, it is the first live camera from the north, or else the one with the newest video.
  const first = useMemo(() => {
    if (!answered) return undefined;
    const newest = (c: Camera) => (found[c.id]!.status === 'live' ? Infinity : found[c.id]!.at ?? 0);
    return beaches.length ? beaches.reduce((a, b) => (newest(b) > newest(a) ? b : a)).id : cameras[0]!.id;
  }, [answered]);
  const camera = cameras.find((c) => c.id === (params.get('camera') ?? first)) ?? beaches[0] ?? cameras[0]!;
  const settled = params.has('camera') || answered;
  const at = cameras.indexOf(camera);
  const next = cameras[at + 1];
  const before = cameras[at - 1];

  const go = useCallback((id: string) => {
    const to = cameras.find((c) => c.id === id);
    if (!to || to.id === camera.id) return;
    setMove({ from: camera, hop: hop(camera, to) });
    setParams({ camera: id }, { replace: true, preventScrollReset: true });
  }, [cameras, camera, setParams]);
  const choose = (id: string) => {
    setTouring(false);
    go(id);
  };

  useEffect(() => {
    if (!touring) return;
    const timer = setTimeout(() => { if (!document.hidden) go((next ?? cameras[0]!).id); }, TOUR_STOP);
    return () => clearTimeout(timer);
  }, [touring, camera.id]);
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || (event.target as HTMLElement).closest('input, select, textarea, video')) return;
      const to = event.key === 'ArrowLeft' ? before : event.key === 'ArrowRight' ? next : undefined;
      if (to) choose(to.id);
    };
    addEventListener('keydown', keys);
    return () => removeEventListener('keydown', keys);
  });
  // The next pictures over are fetched ahead, so a hop does not wait.
  useEffect(() => {
    for (const c of [before, next]) if (c?.photo) Object.assign(new Image(), { crossOrigin: 'anonymous', src: photoUrl(c.photo.url) });
  }, [camera.id]);

  return (
    <>
      <p className="cams-now" role="status">{summary(cameras, found)}</p>
      <div className="hop">
        <CoastMap cameras={cameras} here={camera} from={move?.from ?? null} live={(id) => found[id]?.status === 'live'} onChoose={choose} />
        <div className="hop-stage">
          <Stage key={camera.id} camera={camera} footage={settled ? found[camera.id] : undefined} move={move}
            nearbyReadings={nearby(camera, tides.data?.items ?? [], buoys.data?.items ?? [], now)} now={now} />
          <Rail cameras={cameras} here={camera} found={found} onChoose={choose} />
          <div className="hop-actions">
            <button type="button" disabled={!before} onClick={() => before && choose(before.id)}><Arrow up />{before ? <span><small>Next north</small>{before.name}</span> : <span>Northern end</span>}</button>
            <button type="button" disabled={!next} onClick={() => next && choose(next.id)}><Arrow />{next ? <span><small>Next south</small>{next.name}</span> : <span>Southern end</span>}</button>
            <button type="button" onClick={() => { const to = elsewhere(cameras, camera.id); if (to) choose(to.id); }}><Dice />Surprise me</button>
            <button type="button" aria-pressed={touring} onClick={() => setTouring(!touring)}>{touring ? 'Stop the tour' : 'Tour the coast'}</button>
          </div>
        </div>
      </div>
    </>
  );
}

/** One camera on the big screen. */
function Stage({ camera, footage, move, nearbyReadings, now }: {
  camera: Camera; footage?: Footage; move: { from: Camera; hop: Hop } | null; nearbyReadings: ReturnType<typeof nearby>; now: number;
}) {
  const units = useUnits();
  const [playing, setPlaying] = useState(() => !asked());
  const [state, setState] = useState<Playing>('waiting');
  const [tries, setTries] = useState(0);
  const [old, setOld] = useState<Photo | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  const view = VIEWS[camera.id];
  const [tracing, setTracing] = useState(true);
  const buoy = camera.kind === 'buoy';
  const down = footage?.status === 'down';
  const sky = light(camera.lat, camera.lon, now);
  const filming = !!view && !!footage && !down && !old && state === 'playing';
  const { overlay, seen } = useWaves(video, view, filming && tracing, { height: units.formatWave, speed: units.formatWind });
  const live = footage?.status === 'live';
  const sharing = useSession(camera.id, live && filming && tracing, seen);
  const shown = old ?? (buoy ? camera.photo ?? null : null);
  const style = move && !calm() ? { '--dx': move.hop.dx, '--dy': move.hop.dy } as CSSProperties : undefined;
  return (
    <figure className="cam">
      <div ref={screen} className="cam-screen" data-arriving={!!style} data-kind={camera.kind} style={style}>
        <div className="cam-arrive">
          {buoy && shown && <Panorama key={shown.url} src={shown.url} label={`All the way round the buoy at ${camera.name}, ${photoTime(shown.at)}`} still={calm()} />}
          {!buoy && shown && <img className="cam-still" src={photoUrl(shown.url)} crossOrigin="anonymous" alt={`${camera.name}, ${photoTime(shown.at)}`} />}
          {!buoy && !old && (
            <>
              {camera.photo && !down && state !== 'playing' && <img className="cam-still" src={photoUrl(camera.photo.url)} crossOrigin="anonymous" alt="" />}
              {footage && !down && (
                <LiveVideo key={tries} src={camera.stream!} label={`Video from ${camera.name}`} on={playing} loop={footage.status !== 'live'} keep={!!view && tracing} onState={setState} video={video} />
              )}
              {footage && !down && !playing && <button type="button" className="cam-play" onClick={() => setPlaying(true)}><Triangle />Play the video</button>}
              {(!footage || (!down && playing && state === 'loading')) && <p className="cam-note" data-quiet={!!camera.photo}>Connecting…</p>}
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
            </>
          )}
        </div>
        {filming && tracing && <canvas ref={overlay} className="cam-waves" aria-hidden="true" />}
        {shown && <span className="cam-time">{photoTimeShort(shown.at)}</span>}
        {!shown && footage && !down && state === 'playing' && (
          <>
            <span className="cam-time" data-live={live}>{live ? (tracing && sharing.session ? 'Live, recording' : 'Live') : `Last video, ${day(footage.at!)}, ${clock(footage.at!)}`}</span>
            <div className="cam-tools">
              {view && <button type="button" aria-pressed={tracing} onClick={() => setTracing(!tracing)}>Trace the waves</button>}
              <button type="button" onClick={() => fill(screen.current, video.current)}>Full screen</button>
            </div>
          </>
        )}
        {move && move.hop.km >= 1 && <span className="cam-hop" aria-hidden="true">{units.formatDistance(move.hop.km)} {move.hop.way}</span>}
      </div>
      {live && filming && tracing && <HelpRecord sharing={sharing} />}
      <figcaption>
        <h2>{camera.name}</h2>
        <p>{buoy ? `Buoy off ${STATES[camera.state] ?? camera.state}. ` : `${STATES[camera.state] ?? camera.state}. `}{sky.light ? `It is light there until ${clock(sky.until)} Pacific.` : `It is dark there until ${clock(sky.until)} Pacific.`}</p>
        {view && filming && tracing && <WaveReadings seen={seen} view={view} live={footage.status === 'live'} filmed={footage.at!} camera={camera.id} />}
        <Nearby near={nearbyReadings} />
        <Earlier camera={camera} shown={old} onShow={setOld} />
        <p className="cams-credit">
          {buoy ? 'Pictures' : 'Video and photos'}: {camera.credit}. <a href={camera.url} target="_blank" rel="noreferrer">{buoy ? 'This buoy at NOAA' : 'This camera on webcoos.org'}</a> has more about it.
        </p>
      </figcaption>
    </figure>
  );
}

/** The photos we kept of the last days, newest first, and the way to the page that compares them. */
function Earlier({ camera, shown, onShow }: { camera: Camera; shown: Photo | null; onShow: (photo: Photo | null) => void }) {
  if (!camera.photo) return null;
  return <Kept camera={camera} month={camera.photo.at.slice(0, 7)} shown={shown} onShow={onShow} />;
}
function Kept({ camera, month, shown, onShow }: { camera: Camera; month: string; shown: Photo | null; onShow: (photo: Photo | null) => void }) {
  const { data } = useFetch<MonthOfPhotos>(`/public/cameras/${camera.id}/photos/${month}`);
  const photos = (data?.photos ?? []).slice(-EARLIER_SHOWN).reverse();
  return (
    <div className="kept">
      <div className="kept-head">
        <h3>Earlier photos</h3>
        <Link className="kept-compare" to={`/cameras/compare?camera=${camera.id}`}>Compare over the years</Link>
      </div>
      <div className="kept-row" role="group" aria-label={`Photos from ${camera.name}, newest first`}>
        {camera.kind === 'beach' && <button type="button" className="kept-now" aria-pressed={!shown} onClick={() => onShow(null)}>Video</button>}
        {photos.map((photo, i) => (
          <button key={photo.at} type="button" aria-pressed={shown ? shown.at === photo.at : camera.kind === 'buoy' && i === 0} onClick={() => onShow(photo)}>
            <img src={photoUrl(photo.small)} crossOrigin="anonymous" alt="" loading="lazy" />
            <span>{photoTimeShort(photo.at)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Every camera as a picture, from north to south. The one on screen is kept in the middle. */
function Rail({ cameras, here, found, onChoose }: { cameras: Camera[]; here: Camera; found: Record<string, Footage>; onChoose: (id: string) => void }) {
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    const box = row.current!;
    const mark = box.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (mark) box.scrollTo({ left: mark.offsetLeft - (box.clientWidth - mark.offsetWidth) / 2, behavior: calm() ? 'auto' : 'smooth' });
  }, [here.id]);
  return (
    <nav ref={row} className="hop-rail" aria-label="Cameras, from north to south">
      {cameras.map((c) => {
        const f = found[c.id];
        return (
          <button key={c.id} type="button" aria-pressed={c.id === here.id} onClick={() => onChoose(c.id)} data-live={f?.status === 'live'}>
            <span className="hop-thumb">{c.photo ? <img src={photoUrl(c.photo.small)} crossOrigin="anonymous" alt="" loading="lazy" /> : <span>{f?.status === 'down' ? 'Out of service' : 'No photo yet'}</span>}</span>
            <b>{c.name}</b>
          </button>
        );
      })}
    </nav>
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
          <dd><b>{format(r.value)}</b><span>{r.km < 1 ? `Measured by this ${kind}` : `${r.name} ${kind}, ${units.formatDistance(r.km)} away`}</span><span>{hour(r.at)}</span></dd>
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

/** The traced waves are drawn over the video, so the whole screen is filled, not the video alone. iPhones only let a video. */
function fill(screen: HTMLElement | null, video: (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null) {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else if (screen?.requestFullscreen) screen.requestFullscreen().catch(() => {});
  else video?.webkitEnterFullscreen?.();
}

const Triangle = () => <svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2 1l11 6-11 6z" /></svg>;
const Arrow = ({ up = false }) => <svg viewBox="0 0 14 14" aria-hidden="true" style={up ? undefined : { transform: 'rotate(180deg)' }}><path d="M7 1l5 6H9v6H5V7H2z" /></svg>;
const Dice = () => <svg viewBox="0 0 14 14" aria-hidden="true"><path fillRule="evenodd" d="M3 1h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2zm1.2 2A1.2 1.2 0 1 0 4.2 5.4 1.2 1.2 0 0 0 4.2 3zM7 5.800A1.2 1.2 0 1 0 7 8.2 1.2 1.2 0 0 0 7 5.800zM9.8 8.600a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.400z" /></svg>;
