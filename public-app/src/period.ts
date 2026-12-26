// The period a visitor looks at. It lives in the address, so a link shows the same days to whoever opens it.
// Days are UTC days, counted from 1970, both ends included. That is how the API is asked for them.

const DAY = 86_400_000;
/** The API answers by the hour up to this many days, and by the day above it. */
export const HOURLY_DAYS = 92;

export interface Period {
  from: number;
  to: number;
  /** The choice it came from, when it ends today. */
  preset?: string;
}
export interface Preset { id: string; label: string; past: string; days: number }

/** The first is what the page opens with, and is not written in the address. */
export const PRESETS: Preset[] = [
  { id: '30-days', label: '30 days', past: 'in the past 30 days', days: 30 },
  { id: '3-months', label: '3 months', past: 'in the past 3 months', days: HOURLY_DAYS },
  { id: '1-year', label: '1 year', past: 'in the past year', days: 365 },
  { id: '5-years', label: '5 years', past: 'in the past 5 years', days: 1826 },
];

export const dayNumber = (at: number | string) => Math.floor((typeof at === 'string' ? Date.parse(at) : at) / DAY);
export const isoDay = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);
/** Noon UTC is the same date on the Pacific coast, all year. */
export const noonOf = (n: number) => (n + 0.5) * DAY;
export const lengthOf = (p: Period) => p.to - p.from + 1;
export const SHORTEST = 3;

/** Keeps a period inside the record, and no shorter than three days. */
export function fit(from: number, to: number, first: number, today: number): Period {
  const end = Math.min(Math.max(Math.max(from, to), first + SHORTEST - 1), today);
  const start = Math.max(Math.min(Math.min(from, to), end - SHORTEST + 1), first);
  return { from: start, to: end };
}

export const past = (preset: Preset, today: number): Period => ({ from: today - preset.days + 1, to: today, preset: preset.id });

/** What the address asks for. Anything it can't make sense of is the past 30 days. */
export function readPeriod(search: URLSearchParams, first: number, today: number): Period {
  const [from, to] = [Date.parse(`${search.get('from')}T00:00:00Z`), Date.parse(`${search.get('to')}T00:00:00Z`)];
  if (Number.isFinite(from) && Number.isFinite(to) && dayNumber(to) >= first && dayNumber(from) <= today) return fit(dayNumber(from), dayNumber(to), first, today);
  return past(PRESETS.find((p) => p.id === search.get('period')) ?? PRESETS[0]!, today);
}

/** The part of the address about the period. */
export function writePeriod(period: Period): Record<string, string> {
  if (period.preset) return period.preset === PRESETS[0]!.id ? {} : { period: period.preset };
  return { from: isoDay(period.from), to: isoDay(period.to) };
}

/** The choices worth offering: each must reach further back than the one before it did. */
export const presetsFor = (first: number, today: number) => PRESETS.filter((_, i) => !i || today - first + 1 > PRESETS[i - 1]!.days * 1.1);

const asked = (source: string, from: number, to: number) => `/public/panels/${source}?from=${isoDay(from)}&to=${isoDay(to)}`;
/** The API's own newest month is asked for without dates: it is the one kept ready. */
export const panelPath = (source: string, period: Period) => (period.preset === PRESETS[0]!.id ? `/public/panels/${source}` : asked(source, period.from, period.to));

/**
 * A glider takes weeks to cross, so a line is asked for whole seasons: three months up to the period's end, and for a
 * long period also those around its start, to set one against the other.
 */
export function gliderPaths(period: Period): string[] {
  if (period.preset === PRESETS[0]!.id) return ['/public/panels/gliders'];
  const late = asked('gliders', period.to - HOURLY_DAYS + 1, period.to);
  return lengthOf(period) > 150 ? [asked('gliders', period.from - 45, period.from + 46), late] : [late];
}

/** Whether two moments are near enough in the year to compare them years apart. */
export const sameSeason = (a: number, b: number) => {
  const apart = Math.abs(a - b) / DAY / 365.25;
  return Math.abs(apart - Math.round(apart)) * 365.25 <= 45;
};

/** The moment a glider crossing is best set against: the same season in the period's first year, or its first day. */
export const comparedTo = (period: Period, later: number) => {
  const years = Math.round(lengthOf(period) / 365.25);
  return years ? later - years * 365.25 * DAY : period.from * DAY;
};

/** A mooring is one line on one chart: never less than a year of it, so that the season shows. */
export const mooringPath = (period: Period) =>
  period.preset === PRESETS[0]!.id ? '/public/panels/chaba-surface-temperature' : asked('chaba-surface-temperature', Math.min(period.from, period.to - 364), period.to);

/** The span of the whole record for one tide gauge, a value a day, for the timeline. */
export const timelinePath = (gauge: string, first: number, today: number) => `/public/history/tide-gauges/${gauge}?from=${isoDay(first)}&to=${isoDay(today)}`;
export const hoursPath = (gauge: string, day: number, today: number) => `/public/history/tide-gauges/${gauge}?from=${isoDay(day - 1)}&to=${isoDay(Math.min(day + 1, today))}`;
