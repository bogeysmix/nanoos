// Going from camera to camera along the coast.
import type { Camera } from '@nanoos/shared';
import { kilometres } from './nearby.ts';

export const STATES: Record<string, string> = { WA: 'Washington', OR: 'Oregon', CA: 'California' };

/** From north to south. Two cameras in one spot keep the order they came in. */
export const alongTheCoast = (cameras: Camera[]) => [...cameras].sort((a, b) => b.lat - a.lat);

const POINTS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'] as const;

export interface Hop { km: number; way: (typeof POINTS)[number]; dx: number; dy: number }
/** How far one place is from another and which way, with the direction as steps on the screen: right and down. */
export function hop(from: { lat: number; lon: number }, to: { lat: number; lon: number }): Hop {
  const east = (to.lon - from.lon) * Math.cos((((from.lat + to.lat) / 2) * Math.PI) / 180);
  const north = to.lat - from.lat;
  const length = Math.hypot(east, north) || 1;
  const turn = (Math.atan2(east, north) * 180) / Math.PI;
  return { km: kilometres(from, to), way: POINTS[(Math.round(turn / 45) + 8) % 8]!, dx: east / length, dy: -north / length };
}

/** Somewhere else, never the same place twice in a row. */
export function elsewhere(cameras: Camera[], here: string, random = Math.random): Camera | undefined {
  const others = cameras.filter((c) => c.id !== here);
  return others[Math.floor(random() * others.length)];
}

/** Marks that would lie on top of each other are pushed apart, up and down. */
export function spread<T extends { x: number; y: number }>(marks: T[], room: number): T[] {
  const placed: T[] = [];
  for (const mark of [...marks].sort((a, b) => a.y - b.y)) {
    let y = mark.y;
    for (const other of placed) if (Math.abs(other.x - mark.x) < room && y - other.y < room) y = other.y + room;
    placed.push({ ...mark, y });
  }
  return placed;
}
