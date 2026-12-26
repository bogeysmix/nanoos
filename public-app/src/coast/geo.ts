// Where things sit in the 3D coast. One unit is 100 km; x is east, y is up, z is south.
import middle from './seafloor-middle.png';
import north from './seafloor.png';
import south from './seafloor-south.png';

/** The blocks of ground, from north to south. scripts/build_seafloor.py makes them and prints these bounds. */
export const BLOCKS = [
  { url: north, west: -128, east: -121.8, north: 49.4, south: 40.4 },
  { url: middle, west: -128, east: -120.7904, north: 40.4, south: 35.9985 },
  { url: south, west: -124.1946, east: -116.9979, north: 35.9985, south: 30.9965 },
];
export const CENTER = { lon: -124.9, lat: 44.9 };
export const DEGREE = 1.1132;
/** One squeeze for the whole coast, right in the middle of it, so it can be one piece. At its ends it is a tenth off. */
export const SQUEEZE = Math.cos((41 * Math.PI) / 180);

export const toX = (lon: number) => (lon - CENTER.lon) * DEGREE * SQUEEZE;
export const toZ = (lat: number) => (CENTER.lat - lat) * DEGREE;
export const toLon = (x: number) => x / DEGREE / SQUEEZE + CENTER.lon;
export const toLat = (z: number) => CENTER.lat - z / DEGREE;

/** Depth is stretched, and most near the surface, or the whole ocean would be thinner than this page. */
const POWER = 0.6;
const SOFT = 0.04; // km. Keeps the first metres from being stretched without limit.
export const stretch = (metres: number) => (metres / 1000 + SOFT) ** POWER - SOFT ** POWER;
export const unstretch = (y: number) => ((y + SOFT ** POWER) ** (1 / POWER) - SOFT) * 1000;
/** The same thing for the graphics card. */
export const STRETCH_GLSL = `(pow(-h / 1000.0 + ${SOFT}, ${POWER}) - ${(SOFT ** POWER).toFixed(6)})`;
export const LAND = 0.1; // units per km of height
export const toY = (metres: number) => (metres < 0 ? -stretch(-metres) : (metres / 1000) * LAND);
/** A metre of water level difference, as a column. */
export const LEVEL = 1.7;
export const FLOOR = -2.6;
