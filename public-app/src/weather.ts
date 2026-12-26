// What the map and the charts can show of the weather, and how each measure is written and colored.
import type { CoastalWarning, WarningZone, PlaceForecast, WeatherStation } from '@nanoos/shared';
import { HOUR, indexAt, timeAt, valueAround, type Listed } from './analysis.ts';
import { PRESSURE, pressureColor, TEMPERATURE, temperatureColor, VISIBILITY, visibilityColor, WIND, windColor } from './colors.ts';
import type { Units } from './units';
import type { Box } from './coast/areas';

export type MeasureKey = 'windSpeed' | 'airTemperature' | 'pressure' | 'visibility';
export interface Measure {
  /** As in the address: ?show=wind. */
  id: string;
  key: MeasureKey;
  name: string;
  /** Where there is little room. */
  short: string;
  about: string;
  color: (value: number) => [number, number, number];
  scale: readonly [number, number];
  /** The line on the chart. */
  line: string;
  format: (units: Units, value: number) => string;
  ticks: (units: Units, low: number, high: number) => number[];
  /** Which of two readings matters more, when there is room for one: the higher number. */
  notable: (value: number) => number;
}

export const MEASURES: Measure[] = [
  {
    id: 'wind', key: 'windSpeed', name: 'Wind', short: 'Wind', about: 'The average of the hour, and its strongest gust.',
    color: windColor, scale: WIND, line: '#1f7a6a', format: (u, v) => u.formatWind(v), ticks: (u) => u.windTicks, notable: (v) => v,
  },
  {
    id: 'air-temperature', key: 'airTemperature', name: 'Air temperature', short: 'Air temp', about: 'Colors are the same as for water, so the two can be compared.',
    color: temperatureColor, scale: TEMPERATURE, line: '#a62c47', format: (u, v) => u.formatTemperature(v), ticks: (u, low, high) => u.ticksAcross(low, high), notable: (v) => Math.abs(v - 11),
  },
  {
    id: 'pressure', key: 'pressure', name: 'Air pressure', short: 'Pressure', about: 'A quick fall means that a storm is near. Low pressure also raises the sea.',
    color: pressureColor, scale: PRESSURE, line: '#8a5a2b', format: (u, v) => u.formatPressure(v), ticks: (u) => u.pressureTicks, notable: (v) => 1100 - v,
  },
  {
    id: 'visibility', key: 'visibility', name: 'Visibility', short: 'Visibility', about: 'Only airports measure it, and they stop counting at 10 miles (16 km).',
    color: visibilityColor, scale: VISIBILITY, line: '#3f637c', format: (u, v) => u.formatVisibility(v), ticks: (u) => u.visibilityTicks, notable: (v) => 17 - v,
  },
];

export const measures = (station: WeatherStation, key: MeasureKey) => station[key].some((v) => v !== null);

/** The list that all others are laid along. A station that went silent keeps an older window, so the newest one is it. */
export const clockOf = (stations: WeatherStation[]) =>
  stations.reduce<WeatherStation | undefined>((a, b) => (!a || b.startAt > a.startAt ? b : a), undefined);

/** A station's values step by step along another's clock. */
export function along(clock: Listed & { windSpeed: unknown[] }, station: WeatherStation, key: MeasureKey): (number | null)[] {
  const shift = indexAt(station, timeAt(clock, 0));
  return clock.windSpeed.map((_, i) => station[key][i + shift] ?? null);
}

/** Enough stations for a strip, spread from north to south. From each stretch of coast the one with the fewest gaps. */
export function spread(stations: WeatherStation[], key: MeasureKey, most: number, selected?: string): WeatherStation[] {
  const sorted = stations.filter((s) => measures(s, key)).sort((a, b) => b.lat - a.lat);
  if (sorted.length <= most) return sorted;
  const good = (s: WeatherStation) => (s.id === selected ? Infinity : s[key].filter((v) => v !== null).length);
  return Array.from({ length: most }, (_, i) => sorted
    .slice(Math.round((i * sorted.length) / most), Math.round(((i + 1) * sorted.length) / most))
    .reduce((a, b) => (good(b) > good(a) ? b : a)));
}

export interface Now { station: WeatherStation; value: number; /** Degrees the wind comes from. */ from: number | null }
/** What each station that measures it read at a moment. */
export const readingsAt = (stations: WeatherStation[], key: MeasureKey, time: number): Now[] =>
  stations.flatMap((station) => {
    const value = valueAround(station, station[key], time);
    return value === null ? [] : [{ station, value, from: key === 'windSpeed' ? valueAround(station, station.windDirection, time) : null }];
  });

/** Silent for hours and a station's newest reading is no longer about now. */
export const reporting = (station: WeatherStation, now: number) => now - Date.parse(station.newestDataAt) < 3 * HOUR;

/** The strongest gust in the newest readings. Silent stations are left out. */
export function strongest(stations: WeatherStation[], now: number): { station: WeatherStation; gust: number } | null {
  let best: { station: WeatherStation; gust: number } | null = null;
  for (const station of stations) {
    const gust = station.latest.windGust ?? station.latest.windSpeed;
    if (gust !== null && reporting(station, now) && gust > (best?.gust ?? 0)) best = { station, gust };
  }
  return best;
}

const POINTS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
export const compass = (degrees: number) => POINTS[Math.round(degrees / 45) % 8]!;

// ---------- The week ahead ----------

export interface ForecastDay { at: string; name: string; summary: string; high: number | null; low: number | null; wind: number | null; rain: number | null }
/** Half days put together: each day with the night that follows it. */
export function days(forecast: PlaceForecast): ForecastDay[] {
  const found: ForecastDay[] = [];
  for (const half of forecast.periods) {
    const last = found.at(-1);
    const most = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.max(a, b));
    if (!half.daytime && last && last.low === null) Object.assign(last, { low: half.temperature, wind: most(last.wind, half.windHigh), rain: most(last.rain, half.rainChance) });
    else found.push({ at: half.startAt, name: half.name, summary: half.summary, high: half.daytime ? half.temperature : null, low: half.daytime ? null : half.temperature, wind: half.windHigh, rain: half.rainChance });
  }
  return found;
}

// ---------- Warnings ----------

export interface WarningGroup { name: string; severity: string; warnings: CoastalWarning[] }
const SEVERITY = ['Extreme', 'Severe', 'Moderate', 'Minor'];
const order = (severity: string) => (SEVERITY.indexOf(severity) + 1 || SEVERITY.length + 1);
/** Warnings not yet over that touch an area, by kind, the most severe first. One that nobody could place counts everywhere. */
export function grouped(all: CoastalWarning[], box: Box, now: number): WarningGroup[] {
  const groups = new Map<string, WarningGroup>();
  for (const warning of all) {
    if (Date.parse(warning.endsAt) <= now) continue;
    if (warning.zones.length && !warning.zones.some((z) => z.west <= box.east && z.east >= box.west && z.south <= box.north && z.north >= box.south)) continue;
    const group = groups.get(warning.name) ?? { name: warning.name, severity: warning.severity, warnings: [] };
    if (order(warning.severity) < order(group.severity)) group.severity = warning.severity;
    group.warnings.push(warning);
    groups.set(warning.name, group);
  }
  return [...groups.values()].sort((a, b) => order(a.severity) - order(b.severity) || b.warnings.length - a.warnings.length);
}
/** The list is read again every ten minutes. Older than this it may miss a warning. */
export const STALE = 30 * 60_000;
export const recent = (at: string, now: number) => now - Date.parse(at) < STALE;

/** Some areas under one kind of warning that share their hours. */
export interface WarnedAreas { startsAt: string; endsAt: string; areas: string[]; /** One of them is at the place. */ here: boolean }
export interface WarningCard { name: string; severity: string; windows: WarnedAreas[]; areas: number; /** The hours at the place, when it is among the areas. */ here: WarnedAreas[] }
const NEAR = 0.05; // degrees around a zone. A place on its edge counts as in it: better one warning too many
/** Only the outer edges of a zone are known, so this can be true just outside it. A warning that nobody could place counts as here. */
export const reaches = (warning: CoastalWarning, place: { lat: number; lon: number }) => !warning.zones.length
  || warning.zones.some((z) => place.lon >= z.west - NEAR && place.lon <= z.east + NEAR && place.lat >= z.south - NEAR && place.lat <= z.north + NEAR);

/** Each group as a card. Every area of every warning is in it, once for each time it is warned of. */
export function cardOf(group: WarningGroup, place: { lat: number; lon: number } | undefined): WarningCard {
  const windows = new Map<string, WarnedAreas>();
  for (const w of group.warnings) {
    const key = `${w.startsAt} ${w.endsAt}`;
    const window = windows.get(key) ?? { startsAt: w.startsAt, endsAt: w.endsAt, areas: [], here: false };
    window.areas = [...new Set([...window.areas, ...w.areas.split(';').map((a) => a.trim()).filter(Boolean)])];
    window.here ||= !!place && reaches(w, place);
    windows.set(key, window);
  }
  const sorted = [...windows.values()].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt) || Date.parse(a.endsAt) - Date.parse(b.endsAt));
  return { name: group.name, severity: group.severity, windows: sorted, areas: new Set(sorted.flatMap((w) => w.areas)).size, here: sorted.filter((w) => w.here) };
}

/** The middle of every zone a group covers, each once. */
export const middles = (group: WarningGroup): WarningZone[] => [...new Map(group.warnings.flatMap((w) => w.zones).map((z) => [z.id, z])).values()];
