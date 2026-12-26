import { useEffect, useState } from 'react';
import type { Camera } from '@nanoos/shared';
import { look, type Footage } from './footage';

const EVERY = 60_000;

/** What each camera has to show, by id, looked up again every minute while the page is in front. */
export function useFootage(cameras: Camera[]): Record<string, Footage> {
  const [found, set] = useState<Record<string, Footage>>({});
  useEffect(() => {
    const stop = new AbortController();
    const all = () => {
      if (document.hidden) return;
      for (const camera of cameras) {
        look(camera.stream!, AbortSignal.any([stop.signal, AbortSignal.timeout(15_000)]))
          .catch((): Footage => ({ status: 'down', at: null }))
          .then((footage) => { if (!stop.signal.aborted) set((f) => ({ ...f, [camera.id]: footage })); });
      }
    };
    all();
    const timer = setInterval(all, EVERY);
    document.addEventListener('visibilitychange', all, { signal: stop.signal });
    return () => {
      stop.abort();
      clearInterval(timer);
    };
  }, [cameras]);
  return found;
}
