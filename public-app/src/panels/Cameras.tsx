import type { Camera } from '@nanoos/shared';

export function Cameras({ cameras }: { cameras: Camera[] }) {
  return (
    <>
      <p className="lede">Each link opens the camera’s own page. A camera can be down for weeks, and its page will say so.</p>
      <ul className="cameras">
        {cameras.map((c) => <li key={c.id}><a href={c.url} target="_blank" rel="noreferrer">{c.name}<small>{c.state === 'WA' ? 'Washington' : 'Oregon'}, on webcoos.org</small></a></li>)}
      </ul>
      <p className="source">Cameras: {[...new Set(cameras.map((c) => c.credit))].join(', ')}.</p>
    </>
  );
}
