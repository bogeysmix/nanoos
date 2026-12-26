import { Link } from 'react-router';
import { photoTimeShort, photoUrl, type Camera } from '@nanoos/shared';
import { kmBetween, type Spot } from '../place';
import { useUnits } from '../units';

const SHOWN = 4;

/** The newest photo from the cameras nearest the chosen place. Each opens its camera. */
export function CameraPhotos({ cameras, place }: { cameras: Camera[]; place: Spot | undefined }) {
  const units = useUnits();
  const off = (c: Camera) => (place ? kmBetween(c, place) : 0);
  // A camera we have no photo from yet comes after those with one.
  const near = [...cameras].sort((a, b) => Number(!a.photo) - Number(!b.photo) || off(a) - off(b)).slice(0, SHOWN);
  return (
    <>
      <ul className="photos">
        {near.map((c) => (
          <li key={c.id}>
            <Link to={`/cameras?camera=${c.id}`}>
              {c.photo && <img src={photoUrl(c.photo.small)} crossOrigin="anonymous" alt="" loading="lazy" />}
              <b>{c.name}{c.kind === 'buoy' && ' buoy'}</b>
              <small>{[c.photo ? photoTimeShort(c.photo.at) : c.kind === 'beach' && 'Live video', place && `${units.formatDistance(off(c))} from ${place.name}`].filter(Boolean).join(', ')}</small>
            </Link>
          </li>
        ))}
      </ul>
      <p className="photos-all"><Link to="/cameras">See all {cameras.length} cameras here, with live video from the beaches</Link></p>
      <p className="source">Pictures: {[...new Set(near.map((c) => c.credit))].join(', ')}.</p>
    </>
  );
}
