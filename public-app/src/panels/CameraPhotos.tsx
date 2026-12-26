import { Link } from 'react-router';
import { photoTimeShort, photoUrl, type Camera } from '@nanoos/shared';
import { kmBetween, type Spot } from '../place';
import { useUnits } from '../units';

const SHOWN = 4;
const VIEWS = 6;

/** A buoy's picture is six views side by side, and some lenses are dark. Shows the brightest view and not a seam. */
function aim(image: HTMLImageElement) {
  const pen = Object.assign(document.createElement('canvas'), { width: VIEWS, height: 1 }).getContext('2d', { willReadFrequently: true });
  if (!pen) return;
  pen.drawImage(image, 0, 0, VIEWS, 1);
  const { data } = pen.getImageData(0, 0, VIEWS, 1);
  const light = Array.from({ length: VIEWS }, (_, i) => data[i * 4]! + data[i * 4 + 1]! + data[i * 4 + 2]!);
  const view = image.naturalWidth / VIEWS;
  const seen = image.naturalHeight * (image.clientWidth / image.clientHeight);
  const left = light.indexOf(Math.max(...light)) * view + (view - seen) / 2;
  image.style.objectPosition = `${Math.min(Math.max(left / (image.naturalWidth - seen), 0), 1) * 100}% 50%`;
}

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
              {c.photo && <img src={photoUrl(c.photo.small)} crossOrigin="anonymous" alt="" loading="lazy" onLoad={c.kind === 'buoy' ? (e) => aim(e.currentTarget) : undefined} />}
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
