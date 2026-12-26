// One chosen place, and which instruments speak for it.

export interface Spot { id: string; name: string; state: string; lat: number; lon: number }
/** Two instruments closer than this stand at the same place. */
const SAME = 3;

export function kmBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  return 111.2 * Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180));
}
export const together = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => kmBetween(a, b) < SAME;

/** The instrument at the place itself, or else the nearest. Those that have something to say go first. */
export function nearestTo<T extends { id: string; lat: number; lon: number }>(place: { id: string; lat: number; lon: number } | undefined, all: T[], able: (item: T) => boolean = () => true): T | undefined {
  if (!place) return undefined;
  const some = all.filter(able);
  const off = (item: T) => (item.id === place.id ? -1 : kmBetween(item, place));
  return (some.length ? some : all).reduce<T | undefined>((a, b) => (!a || off(b) < off(a) ? b : a), undefined);
}

/** The places to choose from, north to south in each group. One that stands where another does is left out. */
export function placesOf(groups: { label: string; items: Spot[] }[]): { label: string; items: Spot[] }[] {
  const taken: Spot[] = [];
  return groups.map(({ label, items }) => ({
    label,
    items: [...items].sort((a, b) => b.lat - a.lat).filter((item) => {
      if (taken.some((t) => t.id === item.id || together(t, item))) return false;
      taken.push(item);
      return true;
    }),
  })).filter(({ items }) => items.length > 0);
}
