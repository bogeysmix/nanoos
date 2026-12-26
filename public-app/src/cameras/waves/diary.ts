// What a browser tells the server about the waves it traces, one message every few seconds. The server's side, with the
// limits these numbers have to keep to, is handlers/wave_sessions.py.
import type { SentReadings } from '@nanoos/shared';
import type { Seen } from './watch';

/** Seconds between two rows of the record of foam and fronts. */
const ROW = 5;
/** A wave is told again for this many seconds, because its height and speed become clear only while it is followed. */
const AGAIN = 60;
/** Each new start of the tracing counts its waves from here on, so that no two waves share a number. */
const STEP = 20_000;
const STARTS = 50;

const tidy = (value: number | null) => (value === null ? null : Math.round(value * 100) / 100);

export class Diary {
  private rows: { at: number; crests: number; white: number | null; between: number | null }[] = [];
  private starts = 0;
  private watched = 0;
  private seen: Seen | null = null;

  add(seen: Seen, now: number): void {
    if (seen.watched < this.watched) this.starts++;
    this.watched = seen.watched;
    this.seen = seen;
    if (now - (this.rows.at(-1)?.at ?? 0) >= ROW * 1000) this.rows.push({ at: now, crests: seen.crests, white: seen.white, between: seen.between });
  }

  /** What is new since the last message. */
  message(now: number): SentReadings | null {
    const { seen } = this;
    if (!seen) return null;
    const ago = (at: number) => Math.round(Math.max(0, now - at) / 100) / 10;
    const samples = this.rows.filter((row) => ago(row.at) <= 120).slice(-30).map(({ at, crests, white, between }) => ({ ago: ago(at), crests, white: tidy(white), between: tidy(between) }));
    this.rows = [];
    return {
      summary: { waves: seen.waves.length, height: tidy(seen.height), speed: tidy(seen.speed), between: tidy(seen.between), white: tidy(seen.white) },
      waves: seen.waves.filter((wave) => ago(wave.time) <= AGAIN).slice(-300)
        .map((wave) => ({ id: (this.starts % STARTS) * STEP + (wave.id % STEP), ago: ago(wave.time), height: tidy(wave.height), speed: tidy(wave.speed) })),
      samples,
    };
  }
}
