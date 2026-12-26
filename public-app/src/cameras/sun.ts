// Whether there is light to see by. Good to a couple of minutes, which is plenty for a sentence.
const RAD = Math.PI / 180;
const MINUTE = 60_000;
/** Civil twilight: with the sun this far under the horizon, a beach is too dark to make out. */
const DARK = -6;

/** How high the sun stands, in degrees. */
export function sunHeight(lat: number, lon: number, at: number): number {
  const days = at / 86_400_000 - 10_957.5; // since noon on 1 January 2000, UTC
  const anomaly = (357.529 + 0.98560028 * days) * RAD;
  const long = (280.459 + 0.98564736 * days + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * RAD;
  const tilt = 23.439 * RAD;
  const declination = Math.asin(Math.sin(tilt) * Math.sin(long));
  const ascension = Math.atan2(Math.cos(tilt) * Math.sin(long), Math.cos(long));
  const turn = (280.46062 + 360.98564737 * days + lon) * RAD - ascension;
  return Math.asin(Math.sin(lat * RAD) * Math.sin(declination) + Math.cos(lat * RAD) * Math.cos(declination) * Math.cos(turn)) / RAD;
}

/** Is it light there, and when does that change? */
export function light(lat: number, lon: number, now: number): { light: boolean; until: number } {
  const lit = (at: number) => sunHeight(lat, lon, at) > DARK;
  const is = lit(now);
  let until = now;
  while (lit(until) === is && until < now + 24 * 60 * MINUTE) until += MINUTE;
  return { light: is, until };
}
