import type { Buoy, TideGauge } from '@nanoos/shared';

type Place = { lat: number; lon: number };
/** Gauges are read every six hours and buoys every 20 minutes. Older than this and a reading says nothing about the beach on the screen. */
const FRESH = 36 * 3_600_000;

export function kilometres(a: Place, b: Place): number {
  const east = (a.lon - b.lon) * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return 111.2 * Math.hypot(a.lat - b.lat, east);
}

export interface Reading { value: number; at: string; name: string; km: number }

/** The nearest station with a fresh reading of this kind. */
function nearest<T extends Place & { name: string; newestDataAt: string }>(stations: T[], to: Place, now: number, read: (station: T) => number | null): Reading | null {
  let best: Reading | null = null;
  for (const station of stations) {
    const value = read(station);
    const km = kilometres(station, to);
    if (value === null || now - Date.parse(station.newestDataAt) > FRESH || (best && best.km <= km)) continue;
    best = { value, at: station.newestDataAt, name: station.name, km };
  }
  return best;
}

export const nearby = (camera: Place, gauges: TideGauge[], buoys: Buoy[], now: number) => ({
  waves: nearest(buoys, camera, now, (b) => b.latest.waveHeight),
  water: nearest(buoys, camera, now, (b) => b.latest.temperature),
  tide: nearest(gauges, camera, now, (g) => g.latest.anomaly),
});
