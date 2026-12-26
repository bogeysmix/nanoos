// The parts of the coast a visitor can look at. The page shows one at a time, and everything on it follows.
import type { View } from './scene';

export interface Box { west: number; east: number; south: number; north: number }
/** Where to look from (x east, y up, z south), and the part that has to fit in the picture. */
interface Look { from: [number, number, number]; fit: Box; low: number; high: number }
export interface Area {
  id: string;
  path: string;
  name: string;
  /** As in "along the … coast". */
  coast: string;
  box: Box;
  /** The blocks of ground it needs, by their place in BLOCKS. */
  blocks: number[];
  /** Where the degrees are written: along the west edge and along the south edge. */
  degrees: { lon: number; lat: number; text: string }[];
  /** `tall` is the view from the sea on a phone held upright. */
  looks: Record<View | 'tall', Look>;
}

const box = (west: number, east: number, south: number, north: number): Box => ({ west, east, south, north });
const degrees = (west: number, lats: number[], south: number, lons: number[]) => [
  ...lats.map((lat) => ({ lon: west, lat, text: `${lat}°N` })),
  ...lons.map((lon) => ({ lon, lat: south, text: `${-lon}°W` })),
];

/** From north to south. The first is what the site opens with. */
export const AREAS: Area[] = [
  {
    id: 'pacific-northwest', path: '/', name: 'Pacific Northwest', coast: 'Pacific Northwest',
    box: box(-128, -121.8, 40.4, 49.4), blocks: [0], degrees: degrees(-128, [42, 44, 46, 48], 40.4, [-127, -126, -125]),
    looks: {
      sea: { from: [-1, 0.52, 0.26], fit: box(-127.7, -123.2, 40.5, 49.2), low: -0.8, high: 0.6 },
      tall: { from: [-0.3, 1.05, 0.7], fit: box(-127.9, -122.1, 40.4, 49.3), low: 0, high: 0.3 },
      above: { from: [0, 1, 0.001], fit: box(-128, -121.8, 40.4, 49.4), low: 0, high: 0 },
      below: { from: [-0.62, 0.2, 0.9], fit: box(-127.2, -123.6, 40.8, 44.5), low: -1, high: 0.5 },
    },
  },
  {
    id: 'northern-california', path: '/northern-california', name: 'Northern California', coast: 'Northern California',
    box: box(-128, -120.8, 36, 42.4), blocks: [0, 1], degrees: degrees(-128, [37, 38, 39, 40, 41], 36, [-126, -125, -124, -123]),
    looks: {
      sea: { from: [-0.95, 0.55, 0.62], fit: box(-126.6, -121.6, 36.2, 42), low: -0.6, high: 0.5 },
      tall: { from: [-0.4, 1.05, 0.7], fit: box(-126.4, -121, 36, 42.3), low: 0, high: 0.3 },
      above: { from: [0, 1, 0.001], fit: box(-127.4, -120.8, 36, 42.4), low: 0, high: 0 },
      below: { from: [-0.62, 0.2, 0.9], fit: box(-126, -122, 36.4, 40), low: -1, high: 0.5 },
    },
  },
  {
    id: 'southern-california', path: '/southern-california', name: 'Southern California', coast: 'Southern California',
    box: box(-124.2, -117, 31, 36), blocks: [2], degrees: degrees(-124.19, [32, 33, 34, 35], 31, [-123, -122, -121, -120, -119, -118]),
    looks: {
      sea: { from: [-0.6, 0.58, 0.95], fit: box(-123, -117.1, 31.9, 35.9), low: -0.4, high: 0.5 },
      tall: { from: [-0.3, 1.05, 0.7], fit: box(-122.6, -117, 31.8, 35.9), low: 0, high: 0.3 },
      above: { from: [0, 1, 0.001], fit: box(-124.2, -117, 31, 36), low: 0, high: 0 },
      below: { from: [-0.45, 0.2, 1], fit: box(-121.8, -117.6, 32, 34.8), low: -1, high: 0.5 },
    },
  },
];

export const inside = (area: Area, p: { lon: number; lat: number }) =>
  p.lon >= area.box.west && p.lon <= area.box.east && p.lat >= area.box.south && p.lat <= area.box.north;

/** An area is offered once it has gauges enough to say something about its coast. The first always is. */
export const offered = (gauges: { lon: number; lat: number }[]) =>
  AREAS.filter((area, i) => !i || gauges.filter((g) => inside(area, g)).length >= 3);
