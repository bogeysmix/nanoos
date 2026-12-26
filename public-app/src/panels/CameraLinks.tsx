import { Link } from 'react-router';
import type { Camera } from '@nanoos/shared';

export function CameraLinks({ cameras }: { cameras: Camera[] }) {
  return (
    <>
      <p className="lede">Video from {cameras.length} cameras on the Washington and Oregon coast, next to what the nearest instruments read.</p>
      <ul className="cameras">
        {cameras.map((c) => <li key={c.id}><Link to={`/cameras?camera=${c.id}`}>{c.name}<small>{c.state === 'WA' ? 'Washington' : 'Oregon'}</small></Link></li>)}
      </ul>
      <p className="source">Cameras: {[...new Set(cameras.map((c) => c.credit))].join(', ')}.</p>
    </>
  );
}
