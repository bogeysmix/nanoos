import { useEffect, useRef, useState } from 'react';
import type Hls from 'hls.js';
import { Button, ErrorNote, useAction, type WaveSessionView } from '@nanoos/shared';
import { useUnits } from '../../../../public-app/src/units';
import { useWaves } from '../../../../public-app/src/cameras/waves/useWaves';
import { VIEWS } from '../../../../public-app/src/cameras/waves/views';
import { shiftTimes } from './mp4';
import { download } from './WaveSession';

/** The kept video, traced again while it plays, so the lines always fit the picture and the numbers can be checked. */
export function Replay({ view, playlist }: { view: WaveSessionView; playlist: string }) {
  const units = useUnits();
  const { session } = view;
  const video = useRef<HTMLVideoElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [tracing, setTracing] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const fetching = useAction();
  const { overlay } = useWaves(video, VIEWS[session.camera], ready && tracing, { height: units.formatWave, speed: units.formatWind }, 64);

  useEffect(() => {
    let hls: Hls | null = null, over = false;
    const address = URL.createObjectURL(new Blob([playlist], { type: 'application/vnd.apple.mpegurl' }));
    import('hls.js/light').then(({ default: Player }) => {
      if (over) return;
      if (!Player.isSupported()) return setProblem('This browser can’t play the recording. Save the video instead.');
      const made = new Player();
      hls = made;
      made.on(Player.Events.ERROR, (_, error) => {
        if (error.fatal) setProblem('The video could not be played. Its address works for a few hours, so loading this page again may help.');
      });
      made.loadSource(address);
      made.attachMedia(video.current!);
    }).catch(() => setProblem('The video player could not be loaded. Check your connection and try again.'));
    return () => {
      over = true;
      hls?.destroy();
      URL.revokeObjectURL(address);
    };
  }, [playlist]);

  /** The pieces behind each other are one ordinary video file. */
  const save = () => fetching.run(async () => {
    const start = /#EXT-X-MAP:URI="([^"]+)"/.exec(playlist)?.[1];
    const parts: ArrayBuffer[] = [];
    const clocks = new Map();
    for (const address of [start, ...playlist.split('\n').filter((line) => line && !line.startsWith('#'))]) {
      if (!address) continue;
      const answer = await fetch(address);
      if (!answer.ok) throw new Error('The video could not be fetched. Load this page again and retry.');
      const piece = await answer.arrayBuffer();
      shiftTimes(piece, clocks);
      parts.push(piece);
    }
    download(new Blob(parts, { type: 'video/mp4' }), `${session.camera}-${session.startedAt.slice(0, 16).replace(':', '')}.mp4`);
  });

  const fill = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else screen.current?.requestFullscreen?.().catch(() => {});
  };
  return (
    <section className="replay" aria-label="The recorded video">
      <div ref={screen} className="replay-screen">
        <video ref={video} controls controlsList="nofullscreen" muted playsInline crossOrigin="anonymous" aria-label={`Recorded video of ${session.cameraName}`} onLoadedData={() => setReady(true)} />
        {ready && tracing && <canvas ref={overlay} aria-hidden="true" />}
      </div>
      <div className="waves-actions">
        <Button aria-pressed={tracing} variant={tracing ? 'primary' : 'default'} onClick={() => setTracing(!tracing)}>Trace the waves</Button>
        <Button onClick={fill}>Full screen</Button>
        <Button disabled={fetching.busy} onClick={save}>{fetching.busy ? 'Fetching the video…' : 'Save the video without the tracing'}</Button>
      </div>
      {(problem ?? fetching.error) && <ErrorNote>{problem ?? fetching.error}</ErrorNote>}
    </section>
  );
}
