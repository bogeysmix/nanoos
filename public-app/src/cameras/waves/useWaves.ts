import { useEffect, useRef, useState, type RefObject } from 'react';
import type { View } from './track';
import { NOTHING, WaveWatch, type Seen, type Words } from './watch';

/** Follow the waves in a playing video, draw them on the canvas over it, and say once a second what was seen. */
export function useWaves(video: RefObject<HTMLVideoElement | null>, view: View | undefined, on: boolean, words: Words, foot = 0) {
  const overlay = useRef<HTMLCanvasElement>(null);
  const watch = useRef<WaveWatch>(null);
  const [seen, setSeen] = useState<Seen>(NOTHING);
  if (watch.current) watch.current.words = words;

  useEffect(() => {
    setSeen(NOTHING);
    if (!on || !view || !video.current) return;
    const watching = new WaveWatch(video.current, view, words, setSeen);
    watching.overlay = overlay.current;
    watching.foot = foot;
    watch.current = watching;
    return () => {
      watching.stop();
      watch.current = null;
    };
  }, [on, view, video, foot]);
  return { overlay, seen };
}
