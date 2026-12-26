// Photos from the cameras: their addresses, and picking the ones to put side by side.
import type { Photo } from '../api-types';

/** The public site serves the photos. It asks for them at its own address, and the console at the public site's. */
const SITE = (import.meta.env?.VITE_PUBLIC_URL || '').replace(/\/$/, '');
export const photoUrl = (path: string) => (path.startsWith('/') ? SITE + path : path);

const PACIFIC = 'America/Los_Angeles';
const parts = new Intl.DateTimeFormat('en-US', { timeZone: PACIFIC, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23' });
const long = new Intl.DateTimeFormat('en-US', { timeZone: PACIFIC, month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const short = new Intl.DateTimeFormat('en-US', { timeZone: PACIFIC, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Day of the month and hour of the day on the coast's own clock. */
export function onTheCoast(at: string): { day: number; hour: number; key: string } {
  const p = Object.fromEntries(parts.formatToParts(new Date(at)).map((part) => [part.type, part.value]));
  return { day: Number(p.day), hour: Number(p.hour), key: `${p.year}-${p.month}-${p.day}` };
}
export const photoTime = (at: string) => long.format(new Date(at));
export const photoTimeShort = (at: string) => short.format(new Date(at));
export const hourName = (hour: number) => `${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}`;
export const monthName = (month: string) => new Date(`2024-${month}-15T12:00:00Z`).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' });

/** The hour with photos that is nearest to the wanted one. */
export const nearestHour = (hours: number[], wanted: number) =>
  hours.reduce((best, hour) => (Math.abs(hour - wanted) < Math.abs(best - wanted) ? hour : best), hours[0] ?? wanted);

/** One photo for each day of a month: the one nearest to an hour, if there is one within two hours of it. */
export function byDay(photos: Photo[], hour: number): Photo[] {
  const days = new Map<string, { photo: Photo; off: number }>();
  for (const photo of photos) {
    const on = onTheCoast(photo.at);
    const off = Math.abs(on.hour - hour);
    const best = days.get(on.key);
    if (off <= 2 && (!best || off < best.off)) days.set(on.key, { photo, off });
  }
  return [...days.values()].map((found) => found.photo);
}

export interface Pair { month: string; first: string; second: string }
/**
 * What to open with: the calendar month that the most years have, the latest of those, with its first year against its
 * last. Where a month has one year only, the two are the same.
 */
export function openingPair(months: string[], wanted?: string | null): Pair | null {
  const years = new Map<string, string[]>();
  for (const key of [...months].sort()) years.set(key.slice(5), [...(years.get(key.slice(5)) ?? []), key]);
  const best = wanted && years.has(wanted) ? wanted
    : [...years].sort(([, a], [, b]) => b.length - a.length || (a.at(-1)! < b.at(-1)! ? 1 : -1))[0]?.[0];
  if (!best) return null;
  const all = years.get(best)!;
  return { month: best, first: all[0]!, second: all.at(-1)! };
}
