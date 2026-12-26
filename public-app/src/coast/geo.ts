// Where things sit in the 3D coast. One unit is 100 km; x is east, y is up, z is south.
// The bounds match scripts/build_seafloor.py.
export const BOUNDS = { west: -128, east: -121.8, south: 40.4, north: 49.4 };
export const CENTER = { lon: -124.9, lat: 44.9 };
const DEGREE = 1.1132;
const SQUEEZE = Math.cos((CENTER.lat * Math.PI) / 180);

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
