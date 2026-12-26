// What the page says in words is worked out here, from the data, so no sentence can outlive the numbers behind it.
import type { GliderColumn, GliderLine, MapField, TideGauge } from '@nanoos/shared';

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
/** Older than this and a gauge is left out of anything said about now. */
const FRESH = 2 * DAY;
/** Differences smaller than this (metres) are called "close to predicted". */
const CLOSE = 0.05;

export const average = (values: (number | null)[]): number | null => {
  const good = values.filter((v): v is number => v !== null);
  return good.length ? good.reduce((sum, v) => sum + v, 0) / good.length : null;
};

export interface Standing {
  state: 'above' | 'below' | 'close' | 'mixed' | 'silent';
  low: number;
  high: number;
  reporting: number;
  above: number;
}

/** The last 24 hours along the whole coast. One reading swings by the hour; a day's average does not. */
export function coastNow(gauges: TideGauge[], now: number): Standing & { newestAt: number } {
  const fresh = gauges.filter((g) => now - Date.parse(g.newestDataAt) < FRESH);
  const means = fresh.map((g) => average(g.anomaly.slice(-24))).filter((v) => v !== null);
  return { ...standing(means), newestAt: Math.max(...gauges.map((g) => Date.parse(g.newestDataAt))) };
}

/** A whole period along the coast, from the gauges that reported for at least half of it. */
export const coastOver = (gauges: TideGauge[]) =>
  standing(gauges.filter((g) => g.anomaly.filter((v) => v !== null).length >= g.anomaly.length / 2).map((g) => average(g.anomaly)!));

/** The highest reading at any gauge, and when. */
export function peakAlong(gauges: TideGauge[]) {
  let peak: { gauge: TideGauge; value: number; at: number } | null = null;
  for (const gauge of gauges) {
    const top = highest(gauge, gauge.anomaly, gauge.anomalyMax);
    if (top && (!peak || top.value > peak.value)) peak = { gauge, ...top };
  }
  return peak;
}

function standing(means: number[]): Standing {
  const low = Math.min(...means);
  const high = Math.max(...means);
  const above = means.filter((v) => v > CLOSE).length;
  const below = means.filter((v) => v < -CLOSE).length;
  const state = !means.length ? 'silent' : above === means.length ? 'above' : below === means.length ? 'below' : !above && !below ? 'close' : 'mixed';
  return { state, low, high, reporting: means.length, above };
}

// ---------- Gliders ----------

export interface Placed extends GliderColumn {
  lat: number;
  lon: number;
  /** Kilometres from the coast. */
  offshore: number;
}
/** One trip along the line, in one direction. */
export interface Crossing {
  id: string;
  from: string;
  to: string;
  columns: Placed[];
}

// The open coast where the lines meet it: latitude, longitude. Read off the seafloor grid.
const COAST = [[32.5, -117.12], [33, -117.28], [33.25, -117.45], [33.5, -117.75], [33.75, -118.2], [34, -118.49], [34.25, -119.26], [34.5, -120.49], [35, -120.64], [35.25, -120.89], [35.75, -121.32], [36.25, -121.84], [36.5, -121.93], [36.75, -121.8], [37, -122.19], [37.25, -122.41], [37.75, -122.5], [38, -123], [38.25, -122.98], [38.75, -123.52], [39, -123.69], [39.5, -123.79], [40, -124.05], [40.25, -124.35], [40.5, -124.39], [40.75, -124.19], [41, -124.12], [41.5, -124.08], [46.5, -124.05], [47, -124.17], [47.5, -124.35], [47.75, -124.44], [48, -124.67]] as const;
function coastAt(lat: number): number {
  const i = Math.min(Math.max(COAST.findIndex(([l]) => l >= lat), 1), COAST.length - 1);
  const [a, b] = [COAST[i - 1]!, COAST[i]!];
  const t = Math.min(Math.max((lat - a[0]) / (b[0] - a[0]), 0), 1);
  return a[1] + t * (b[1] - a[1]);
}

const TURN = 0.2; // degrees of longitude back the other way before it counts as turning round
const BREAK = 5 * DAY;

/**
 * Gliders zigzag between the coast and deep water for months. This cuts a line's record at each turn, so one
 * trip can be drawn as a section and set beside another. Oldest first; short fragments are dropped.
 */
export function crossings(line: GliderLine): Crossing[] {
  const placed = line.columns
    .filter((c): c is GliderColumn & { lat: number; lon: number } => c.lat !== null && c.lon !== null)
    .map((c): Placed => ({ ...c, offshore: Math.max(0, (coastAt(c.lat) - c.lon) * 111.32 * Math.cos((c.lat * Math.PI) / 180)) }));
  const runs: Placed[][] = [];
  let run: Placed[] = [];
  let heading = 0;
  let furthest = 0; // index in the run of the point furthest along its heading
  for (const column of placed) {
    const last = run.at(-1);
    if (last && Date.parse(column.at) - Date.parse(last.at) > BREAK) {
      runs.push(run);
      run = [];
      heading = 0;
    }
    run.push(column);
    if (run.length === 1) {
      furthest = 0;
      continue;
    }
    const extreme = run[furthest]!;
    const moved = column.lon - extreme.lon;
    if (!heading) {
      if (Math.abs(moved) >= TURN) {
        heading = Math.sign(moved);
        furthest = run.length - 1;
      }
    } else if (moved * heading >= 0) {
      furthest = run.length - 1;
    } else if (Math.abs(moved) >= TURN) {
      runs.push(run.slice(0, furthest + 1));
      run = run.slice(furthest);
      heading = -heading;
      furthest = run.length - 1;
    }
  }
  if (run.length) runs.push(run);
  const span = (r: Placed[]) => Math.max(...r.map((c) => c.lon)) - Math.min(...r.map((c) => c.lon));
  const widest = Math.max(...runs.map(span));
  return runs
    .filter((r) => r.length >= 4 && span(r) >= widest * 0.4)
    .map((r) => ({ id: r[0]!.at, from: r[0]!.at, to: r.at(-1)!.at, columns: r }));
}

export const middle = (c: Crossing) => (Date.parse(c.from) + Date.parse(c.to)) / 2;

/**
 * The crossing to set the newest one against: the latest that is about a month older, or else the oldest. With `target`,
 * the one nearest that moment.
 */
export function earlierThan(all: Crossing[], later: Crossing, target?: (later: number) => number): Crossing | undefined {
  const before = all.filter((c) => middle(c) < middle(later));
  if (target && before.length) {
    const wanted = target(middle(later));
    return before.reduce((a, b) => (Math.abs(middle(b) - wanted) < Math.abs(middle(a) - wanted) ? b : a));
  }
  return before.findLast((c) => middle(later) - middle(c) >= 25 * DAY) ?? before[0];
}

export const UPPER = 100; // metres
const upperMean = (column: GliderColumn, step: number) => average(column.temperature.slice(0, UPPER / step));

/** How much warmer the top 100 m was on the later crossing, only where both passed the same place. */
export function warming(earlier: Crossing, later: Crossing, step: number): number | null {
  const changes: number[] = [];
  for (const column of later.columns) {
    const near = earlier.columns
      .filter((c) => Math.abs(c.lat - column.lat) < 0.15 && Math.abs(c.lon - column.lon) < 0.12)
      .sort((a, b) => Math.abs(a.lon - column.lon) - Math.abs(b.lon - column.lon))[0];
    if (!near) continue;
    const [was, is] = [upperMean(near, step), upperMean(column, step)];
    if (was !== null && is !== null) changes.push(is - was);
  }
  return changes.length >= 5 ? average(changes) : null;
}

/** Average temperature near one depth over a whole crossing. */
export const atDepth = (crossing: Crossing, step: number, metres: number) =>
  average(crossing.columns.map((c) => c.temperature[Math.floor(metres / step)] ?? null));

// ---------- Maps ----------

/** The average over a map layer inside a box, and how much of it is above normal. Cells shrink toward the pole, so they are weighed. */
export function overMap(field: MapField, box: { west: number; east: number; south: number; north: number }): { mean: number; above: number } | null {
  let [sum, above, area] = [0, 0, 0];
  field.values.forEach((value, i) => {
    const [lon, lat] = [field.west + (i % field.width) * field.step, field.north - Math.floor(i / field.width) * field.step];
    if (value === null || lon < box.west || lon > box.east || lat < box.south || lat > box.north) return;
    const cell = Math.cos((lat * Math.PI) / 180);
    [sum, above, area] = [sum + value * cell, above + (value > 0 ? cell : 0), area + cell];
  });
  return area ? { mean: sum / area, above: above / area } : null;
}

// ---------- Lists of readings ----------

/** Long periods come as one average for each UTC day, short ones by the hour. */
export interface Listed { startAt: string; stepHours?: number }
const stepOf = (item: Listed) => item.stepHours ?? 1;
export const daily = (item: Listed) => stepOf(item) >= 24;
/** The moment a value stands for: its hour, or the middle of its day. */
export const timeAt = (item: Listed, i: number) => Date.parse(item.startAt) + (i + (daily(item) ? 0.5 : 0)) * stepOf(item) * HOUR;
export const indexAt = (item: Listed, time: number) => (daily(item) ? Math.floor : Math.round)((time - Date.parse(item.startAt)) / (stepOf(item) * HOUR));

/** The highest of a list, and when. `highs` holds each day's highest hour when the values are averages. */
export function highest(item: Listed, values: (number | null)[], highs?: (number | null)[] | null): { value: number; at: number } | null {
  let best: { value: number; at: number } | null = null;
  (highs ?? values).forEach((value, i) => {
    if (value !== null && (!best || value > best.value)) best = { value, at: timeAt(item, i) };
  });
  return best;
}

/** A value from a list at a moment. Hourly ones look back a few hours, since buoys often skip one. */
export function valueAround(item: Listed, values: (number | null)[], time: number): number | null {
  const i = indexAt(item, time);
  for (let k = 0; k <= (daily(item) ? 0 : 3); k++) if (values[i - k] != null) return values[i - k]!;
  return null;
}

/** Where a month stands among the same months of other years, the warmest first. null: too few years to say. */
export function rankOf(months: { month: string; anomaly: number }[], one: { month: string; anomaly: number }): { place: number; of: number } | null {
  const same = months.filter((m) => m.month.slice(5) === one.month.slice(5));
  return same.length < 10 ? null : { place: same.filter((m) => m.anomaly > one.anomaly).length + 1, of: same.length };
}

/** The stretch of coast a place lies on, or the nearest one. */
export function stretchAt<T extends { south: number; north: number }>(stretches: T[], lat: number): T | undefined {
  const off = (s: T) => Math.max(s.south - lat, lat - s.north, 0);
  return stretches.reduce<T | undefined>((a, b) => (!a || off(b) < off(a) ? b : a), undefined);
}

export type Against = 'more' | 'usual' | 'less';
export interface Growing { year: number; /** Share of the water near the shore above normal, averaged over its months. */ above: number; months: number }

/** April to September of each year, for the years with at least four of those months. */
export function growingSeasons(months: { month: string; above: number }[]): Growing[] {
  const years = new Map<number, number[]>();
  for (const m of months) {
    const number = Number(m.month.slice(5));
    if (number < 4 || number > 9) continue;
    const year = Number(m.month.slice(0, 4));
    years.set(year, [...(years.get(year) ?? []), m.above]);
  }
  return [...years].filter(([, all]) => all.length >= 4).map(([year, all]) => ({ year, above: all.reduce((a, b) => a + b, 0) / all.length, months: all.length }));
}

/** Whether a season lies in the top, middle or bottom third of all of them. null: fewer than ten to go by. */
export function thirdOf(all: number[], one: number): Against | null {
  if (all.length < 10) return null;
  const lower = all.filter((v) => v < one).length / (all.length - 1);
  return lower > 2 / 3 ? 'more' : lower < 1 / 3 ? 'less' : 'usual';
}

/** The average of a map within some distance of a place. null: it has nothing there. */
export function meanNear(field: { west: number; north: number; step: number; width: number; values: (number | null)[] }, place: { lat: number; lon: number }, km: number): number | null {
  let [sum, count] = [0, 0];
  field.values.forEach((value, i) => {
    if (value === null) return;
    const lat = field.north - Math.floor(i / field.width) * field.step;
    const lon = field.west + (i % field.width) * field.step;
    if (111.2 * Math.hypot(lat - place.lat, (lon - place.lon) * Math.cos((lat * Math.PI) / 180)) > km) return;
    sum += value;
    count++;
  });
  return count ? sum / count : null;
}
