import { Link } from 'react-router';
import type { Camera } from '@nanoos/shared';
import { STATES } from '../cameras/hops';

/** What there is to see, in words: "Video from 5 beaches and pictures from 9 buoys". */
function told(cameras: Camera[]): string {
  const beaches = cameras.filter((c) => c.kind === 'beach').length;
  const buoys = cameras.length - beaches;
  return [beaches && `Video from ${beaches} beach cameras`, buoys && `${beaches ? 'h' : 'H'}ourly pictures from ${buoys} buoys at sea`].filter(Boolean).join(' and ');
}

export function CameraLinks({ cameras }: { cameras: Camera[] }) {
  return (
    <>
      <p className="lede">{told(cameras)}, next to what the nearest instruments read.</p>
      <ul className="cameras">
        {cameras.map((c) => <li key={c.id}><Link to={`/cameras?camera=${c.id}`}>{c.name}<small>{c.kind === 'buoy' ? 'Buoy at sea' : STATES[c.state] ?? c.state}</small></Link></li>)}
      </ul>
      <p className="source">Cameras: {[...new Set(cameras.map((c) => c.credit))].join(', ')}.</p>
    </>
  );
}
