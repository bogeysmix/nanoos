// Units and dates. The API is metric and UTC; visitors choose feet and °F or metric, and times are the coast's own.
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { noonOf, PRESETS, type Period } from './period';

export type System = 'us' | 'metric';
const KEY = 'units';
const FEET = 3.28084;

function build(system: System) {
  const us = system === 'us';
  const signed = (text: string, value: number) => (value > 0 ? `+${text}` : text.replace('-', '−'));
  const level = (m: number) => (us ? m * FEET : m * 100);
  const levelText = (m: number) => `${level(m).toFixed(us ? 1 : 0)}`.replace(/^-(0(\.0)?)$/, '$1');
  const temperature = (c: number) => (us ? c * 1.8 + 32 : c);
  return {
    system,
    /** A water level in the unit it is shown in, for scales. */
    level,
    levelUnit: us ? 'ft' : 'cm',
    levelTicks: us ? [-3, -2, -1, 0, 1, 2, 3, 4, 5, 6].map((n) => n / FEET) : [-1, -0.5, 0, 0.5, 1, 1.5, 2],
    formatLevel: (m: number) => `${levelText(m).replace('-', '−')} ${us ? 'ft' : 'cm'}`,
    formatDifference: (m: number) => `${signed(levelText(m), Number(levelText(m)))} ${us ? 'ft' : 'cm'}`,
    formatWholeLevel: (m: number) => `${Math.round(level(m) * 10) / 10}`.replace('-', '−') + (us ? ' ft' : ' cm'),
    levelRange: (a: number, b: number) =>
      levelText(a) === levelText(b) ? `${levelText(a)} ${us ? 'feet' : 'cm'}` : `${levelText(a)} to ${levelText(b)} ${us ? 'feet' : 'cm'}`,
    temperature,
    temperatureUnit: us ? '°F' : '°C',
    temperatureTicks: us ? [40, 45, 50, 55, 60, 65].map((f) => (f - 32) / 1.8) : [4, 6, 8, 10, 12, 14, 16, 18],
    /** About five round temperatures across a range. */
    ticksAcross: (low: number, high: number) => {
      const [a, b] = [temperature(low), temperature(high)];
      const step = [0.5, 1, 2, 5, 10].find((n) => (b - a) / n <= 6) ?? 10;
      return Array.from({ length: Math.floor((b - Math.ceil(a / step) * step) / step) + 1 }, (_, i) => Math.ceil(a / step) * step + i * step).map((t) => (us ? (t - 32) / 1.8 : t));
    },
    formatTemperature: (c: number) => `${temperature(c).toFixed(1)} ${us ? '°F' : '°C'}`,
    formatWarming: (c: number) => `${Math.abs(c * (us ? 1.8 : 1)).toFixed(1)} ${us ? '°F' : '°C'}`,
    depthTicks: us ? [100, 300, 600, 1500, 3000].map((ft) => ft / FEET) : [50, 100, 200, 500, 1000],
    formatDepth: (m: number) => (us ? `${(m < 15 ? Math.round(m * FEET) : Math.round((m * FEET) / 10) * 10).toLocaleString('en-US')} ft` : `${m < 5 ? m : Math.round(m).toLocaleString('en-US')} m`),
    formatWave: (m: number) => (us ? `${Math.round(m * FEET)} ft` : `${m.toFixed(1)} m`),
    waveTicks: us ? [0, 5, 10, 15, 20, 25, 30, 40, 50].map((ft) => ft / FEET) : [0, 2, 4, 6, 8, 10, 12, 14],
    /** Wind in m/s. Forecasts on land say miles an hour, those at sea say knots. */
    formatWind: (v: number) => (us ? `${Math.round(v * 2.23694)} mph` : `${Math.round(v)} m/s`),
    formatWindFully: (v: number) => (us ? `${Math.round(v * 2.23694)} mph (${Math.round(v * 1.94384)} knots)` : `${v.toFixed(1)} m/s`),
    windTicks: us ? [0, 10, 20, 30, 40, 50, 60, 80, 100].map((mph) => mph / 2.23694) : [0, 5, 10, 15, 20, 25, 30, 40],
    /** Upwelling, m³ a second for each metre of coast. */
    formatRising: (v: number) => (us ? `${(v * 10.7639).toFixed(1)} cu ft/s per foot of coast` : `${v.toFixed(2)} m³/s per metre of coast`).replace('-', '−'),
    risingTicks: us ? [-20, -15, -10, -5, 0, 5, 10, 15, 20, 25, 30].map((v) => v / 10.7639) : [-2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 2.5, 3],
    formatRisingTick: (v: number) => String(us ? Math.round(v * 10.7639) : v).replace('-', '−'),
    formatPressure: (v: number) => `${Math.round(v)} ${us ? 'mb' : 'hPa'}`,
    pressureTicks: [960, 970, 980, 990, 1000, 1010, 1020, 1030, 1040],
    /** The instruments stop counting at 10 miles, 16.1 km. */
    formatVisibility: (km: number) => {
      const [value, most] = us ? [km / 1.609344, 10] : [km, 16];
      return `${value >= most ? `${most}+` : value < 3 ? Math.round(value * 10) / 10 : Math.round(value)} ${us ? 'mi' : 'km'}`;
    },
    visibilityTicks: us ? [0, 2, 4, 6, 8, 10].map((mi) => mi * 1.609344) : [0, 4, 8, 12, 16],
    distanceStep: us ? 1.609344 : 1,
    formatDistance: (km: number) => (us ? `${Math.round(km / 1.609344)} mi` : `${Math.round(km)} km`),
  };
}
export type Units = ReturnType<typeof build>;

const Context = createContext<{ units: Units; setSystem: (system: System) => void }>({ units: build('us'), setSystem: () => {} });
export const useUnits = () => useContext(Context).units;

function saved(): System {
  try {
    return localStorage.getItem(KEY) === 'metric' ? 'metric' : 'us';
  } catch {
    return 'us'; // storage can be blocked
  }
}

export function UnitsProvider({ children }: { children: ReactNode }) {
  const [system, set] = useState<System>(saved);
  const value = useMemo(() => ({
    units: build(system),
    setSystem: (next: System) => {
      set(next);
      try {
        localStorage.setItem(KEY, next);
      } catch {
        /* the choice then lasts for this visit only */
      }
    },
  }), [system]);
  return <Context value={value}>{children}</Context>;
}

export function UnitsSwitch() {
  const { units, setSystem } = useContext(Context);
  return (
    <div className="switch" role="group" aria-label="Units">
      <button type="button" aria-pressed={units.system === 'us'} onClick={() => setSystem('us')}>ft, °F</button>
      <button type="button" aria-pressed={units.system === 'metric'} onClick={() => setSystem('metric')}>cm, °C</button>
    </div>
  );
}

const pacific = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', ...options });
  return (at: number | string) => format.format(typeof at === 'string' ? new Date(at) : at);
};
/** Without a year, for the marks along a chart. */
export const shortDay = pacific({ month: 'short', day: 'numeric' });
export const year = pacific({ year: 'numeric' });
const thisYear = (at: number | string) => year(at) === year(Date.now());
export const dayAndYear = pacific({ month: 'short', day: 'numeric', year: 'numeric' });
export const month = pacific({ month: 'short' });
export const monthAndYear = pacific({ month: 'long', year: 'numeric' });
/** A date says its year unless it is this one. */
export const day = (at: number | string) => (thisYear(at) ? shortDay(at) : dayAndYear(at));
const shortHour = pacific({ weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric' });
const longHour = pacific({ month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric' });
export const hour = (at: number | string) => (thisYear(at) ? shortHour(at) : longHour(at));
export const weekday = pacific({ weekday: 'long' });
export const clock = pacific({ hour: 'numeric', minute: '2-digit' });
const clockHour = pacific({ hour: 'numeric' });
const shortWeekday = pacific({ weekday: 'short' });
const roundClock = (at: number) => (new Date(at).getUTCMinutes() ? clock(at) : clockHour(at));
/** "Until Sat 3 PM", "Sat 4 AM to 10 AM". Days a week or more away get their date. */
export function hoursBetween(from: string, to: string, now: number): string {
  const [start, end] = [Date.parse(from), Date.parse(to)];
  const at = (t: number) => `${Math.abs(t - now) < 6 * 86_400_000 ? shortWeekday(t) : day(t)} ${roundClock(t)}`;
  if (start <= now) return `Until ${at(end)}`;
  return `${at(start)} to ${day(start) === day(end) ? roundClock(end) : at(end)}`;
}
/** Two dates of one year name it once. */
const two = (word: string) => (from: number | string, to: number | string) => `${year(from) === year(to) ? shortDay(from) : day(from)} ${word} ${day(to)}`;
export const between = two('and');
export const dateRange = two('to');

export const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

/** The period in words that follow a statement: "in the past year", "from Jan 3 to Mar 4, 2023". */
export const inWords = (period: Period) => PRESETS.find((p) => p.id === period.preset)?.past ?? `from ${dateRange(noonOf(period.from), noonOf(period.to))}`;

/** About `most` round dates to mark along a stretch of time: days, then firsts of months, then years. */
export function dateMarks(from: number, to: number, most: number): { at: number; text: string }[] {
  const DAY = 86_400_000;
  const days = (to - from) / DAY;
  const noon = (y: number, m: number, d = 1) => Date.UTC(y, m, d, 20); // about noon on the coast
  const marks: { at: number; text: string }[] = [];
  if (days <= 60) {
    const every = [1, 2, 3, 7, 14].find((n) => days / n <= most) ?? 21;
    const last = new Date(to);
    for (let at = noon(last.getUTCFullYear(), last.getUTCMonth(), last.getUTCDate() - (days > 5 ? 1 : 0)); at >= from; at -= every * DAY) if (at <= to) marks.unshift({ at, text: shortDay(at) });
    return marks;
  }
  const every = [1, 2, 3, 6, 12].find((n) => days / 30.4 / n <= most) ?? 24;
  const first = new Date(from);
  for (let m = Math.ceil(first.getUTCMonth() / every) * every, y = first.getUTCFullYear(); noon(y, m) <= to; m += every) {
    const at = noon(y, m);
    if (at >= from) marks.push({ at, text: m % 12 === 0 ? year(at) : month(at) });
  }
  return marks;
}
