import { useEffect, useRef, useState, type Ref } from 'react';
import type Hls from 'hls.js';

export type Playing = 'waiting' | 'loading' | 'playing' | 'failed';
/** A stream that shows nothing in this time is given up. */
const PATIENCE = 20_000;

interface Props {
  src: string;
  label: string;
  /** Load and play. Off, nothing is fetched. */
  on: boolean;
  /** The camera has stopped: play the few seconds it left behind, over and over. */
  loop: boolean;
  /** A small picture takes the smallest version of the video. */
  small?: boolean;
  /** Go on when scrolled off the screen: its waves are being traced, and the readings are further down. */
  keep?: boolean;
  onState?: (state: Playing) => void;
  video?: Ref<HTMLVideoElement>;
}

/** One camera's stream, without sound. It stops loading when it is off the screen (unless kept) or the tab is in the background. */
export function LiveVideo({ src, label, on, loop, small = false, keep = false, onState, video }: Props) {
  const own = useRef<HTMLVideoElement>(null);
  const tell = useRef(onState);
  tell.current = onState;
  const [seen, setSeen] = useState(false);
  const [front, setFront] = useState(!document.hidden);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const watch = new IntersectionObserver(([entry]) => setSeen(entry!.isIntersecting));
    watch.observe(own.current!);
    const turn = () => setFront(!document.hidden);
    document.addEventListener('visibilitychange', turn);
    return () => {
      watch.disconnect();
      document.removeEventListener('visibilitychange', turn);
    };
  }, []);

  const active = on && (seen || keep) && front;
  useEffect(() => {
    const player = own.current!;
    const say = (state: Playing) => {
      setShown(state === 'playing');
      tell.current?.(state);
    };
    if (!active) return say('waiting');
    let hls: Hls | null = null;
    let over = false;
    const events = new AbortController();
    const stop = () => {
      over = true;
      events.abort();
      clearTimeout(timer);
      hls?.destroy();
      player.removeAttribute('src');
      player.load();
    };
    const fail = () => {
      if (over) return;
      stop();
      say('failed');
    };
    let timer = setTimeout(fail, PATIENCE);
    const play = () => { player.play().catch(() => {}); };
    // Back to the first second there is, once the last has been shown.
    const again = () => {
      const { buffered } = player;
      if (!loop || !buffered.length || player.currentTime < buffered.end(buffered.length - 1) - 0.4) return;
      player.currentTime = buffered.start(0) + 0.05;
      play();
    };
    const { signal } = events;
    player.addEventListener('timeupdate', () => {
      clearTimeout(timer);
      timer = setTimeout(fail, PATIENCE);
      say('playing');
      again();
    }, { signal });
    player.addEventListener('waiting', again, { signal });
    player.addEventListener('ended', again, { signal });
    say('loading');

    import('hls.js/light').then(({ default: Player }) => {
      if (over) return;
      if (!Player.isSupported()) {
        player.addEventListener('error', fail, { signal }); // older iPhones play these streams by themselves
        player.src = src;
        return play();
      }
      const made = new Player({
        capLevelToPlayerSize: true,
        maxBufferLength: small && !loop ? 6 : 30,
        backBufferLength: loop ? Infinity : 0,
        ...(loop && { startPosition: 0, liveMaxLatencyDuration: Infinity, liveSyncDuration: 6 }),
      });
      hls = made;
      made.on(Player.Events.MANIFEST_PARSED, () => {
        if (small) made.autoLevelCapping = 0;
        play();
      });
      made.on(Player.Events.FRAG_BUFFERED, (_, { frag }) => {
        // All there is has arrived: stop asking for more.
        const details = made.levels[frag.level]?.details;
        if (loop && details && frag.sn === details.endSN) made.stopLoad();
      });
      made.on(Player.Events.ERROR, (_, error) => { if (error.fatal) fail(); });
      made.loadSource(src);
      made.attachMedia(player);
    }).catch(fail);
    return () => { if (!over) stop(); };
  }, [active, src, small, loop]);

  return (
    <video muted playsInline crossOrigin="anonymous" aria-label={label || undefined} aria-hidden={!label} data-shown={shown} ref={(element) => {
      own.current = element;
      if (typeof video === 'function') video(element);
      else if (video) video.current = element;
    }} />
  );
}
