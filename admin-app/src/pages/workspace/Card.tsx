import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { WorkspaceList } from '@nanoos/shared';
import { readPicture } from './pictures';

export type WorkspaceRow = WorkspaceList['workspaces'][number];

/** One workspace as a card that opens it: a picture of its dashboard, its name, and when it last changed. */
export function WorkspaceCard({ row, to, by }: { row: WorkspaceRow; to: string; by?: boolean }) {
  const shared = row.sharedWith?.length ?? 0;
  return (
    <Link className="ws-card" to={to}>
      <Cover row={row} />
      <h3>{row.title}</h3>
      <p>{[by && `By ${row.personName}`, `Changed ${ago(row.updatedAt)}`, shared > 0 && `Shared with ${shared}`].filter(Boolean).join(' · ')}</p>
    </Link>
  );
}

function Cover({ row }: { row: WorkspaceRow }) {
  const box = useRef<HTMLDivElement>(null);
  const [picture, setPicture] = useState<string | null>(null);
  // Read when it comes into view, because there can be many.
  useEffect(() => {
    if (!row.picture) return setPicture(null);
    let current = true;
    const watch = new IntersectionObserver(([entry]) => {
      if (!entry!.isIntersecting) return;
      watch.disconnect();
      readPicture(row.workspaceId, row.picture!).then((got) => current && setPicture(got));
    }, { rootMargin: '300px' });
    watch.observe(box.current!);
    return () => {
      current = false;
      watch.disconnect();
    };
  }, [row.workspaceId, row.picture]);
  return (
    <div className="ws-cover" ref={box}>
      {picture ? <img src={picture} alt="" /> : <Waves seed={row.workspaceId} />}
      {!row.picture && <span>No dashboard yet</span>}
    </div>
  );
}

/** Its own waves for each workspace, so that two without a picture still look different. */
function Waves({ seed }: { seed: string }) {
  let state = [...seed].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) >>> 0, 7);
  const next = () => (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const [a, b, c, pace, high] = [next() * 6, next() * 6, next() * 6, 1 + next() * 2, 8 + next() * 14];
  const line = (n: number) => Array.from({ length: 33 }, (_, i) => {
    const x = i / 32;
    const y = 60 + n * 15 + high * Math.sin(a + x * pace * 6 + n * 0.22) + high * 0.5 * Math.sin(b + x * 11 - n * 0.3 + c);
    return `${i ? 'L' : 'M'}${(x * 320).toFixed(1)} ${y.toFixed(1)}`;
  }).join('');
  return <svg viewBox="0 0 320 256" preserveAspectRatio="none" aria-hidden="true">{Array.from({ length: 12 }, (_, n) => <path key={n} d={line(n)} style={{ opacity: 1 - n * 0.075 }} />)}</svg>;
}

const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [['day', 86400], ['hour', 3600], ['minute', 60]];
const words = new Intl.RelativeTimeFormat('en-US', { numeric: 'auto' });
function ago(time: string) {
  const seconds = (Date.now() - Date.parse(time)) / 1000;
  if (seconds > 30 * 86400) return new Date(time).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const [unit, size] = STEPS.find(([, size]) => seconds >= size) ?? ['second', 0];
  return size ? words.format(-Math.floor(seconds / size), unit) : 'just now';
}
