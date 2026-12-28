// Following breaking waves through a camera's video. It works on grey pictures, a few a second, and knows nothing
// about browsers, so the tests can feed it a sea that is made up.
//
// A breaking wave pushes a white front over darker water. In the picture that is an edge, bright above and dark below,
// that is many columns wide and moves down, toward the beach. Those edges are found column by column, joined sideways
// into crests, and each crest is followed from picture to picture.

/** What is known about a camera's picture. Rows and columns are fractions of the picture, from the top left. */
export interface View {
  /** The rows worth looking at: from above the horizon to below the last of the water. */
  top: number;
  bottom: number;
  /** The row of the horizon at the left and right edge. Null when it is not in the picture: then no heights. */
  horizon: [number, number] | null;
  /** The camera's height above the beach, metres, and how far off that may be, as a fraction. */
  height: number | null;
  heightError: number;
  /** How strongly the lens magnifies: its focal length over the picture's height. Null when unknown: then no speeds. */
  zoom: number | null;
  /** The camera is close in, so waves are many rows tall wherever they are. */
  zoomed: boolean;
  /** Outline of the water where waves break, clear of jetties, sand and trees. */
  water: [number, number][];
}

export interface Picture {
  /** Brightness, 0 to 255, row by row. Covers the full width, and the view's rows from `top` to `bottom`. */
  grey: Uint8Array | Uint8ClampedArray;
  columns: number;
  rows: number;
  /** Seconds. Only differences count. */
  at: number;
}

export interface Crest {
  id: number;
  /** Row of the front in each column, in rows of the picture given; NaN where there is no front. */
  line: Float32Array;
  since: number;
  /** Metres, once enough of the wave was seen starting to break. */
  height: number | null;
  /** Metres a second toward the beach, once it was followed long enough. */
  speed: number | null;
}
export interface Wave { id: number; at: number; height: number | null; speed: number | null }

/** Columns of brightness a picture is boiled down to. */
export const COLUMNS = 160;
const LINK = 2; // rows a crest may step between neighbouring columns
const SHORTEST = 14; // columns, to be taken up and to stay
/** Columns a front must still fill to be shown. Close in, the picture is full of small ones. */
const SHOWN = 18, SHOWN_ZOOMED = 26;
const PROVEN = 2; // seconds a front is followed before it counts
const LOST = 1.2; // seconds without a front before it is given up
const NEW_FOAM = 1; // foam counts as the wave's own when the spot was dark this many seconds ago
const FOAM_TIME = 1.2; // seconds after breaking starts in a column in which its foam is still only the wave itself
const HEIGHT_COLUMNS = 3; // columns that have to show the height in one picture
const HEIGHT_SAMPLES = 4; // pictures
const SHAPE = 16 / 9; // of every camera's picture
const SPEED_STEPS = 5; // half seconds over which a speed is taken
const COARSEST = 8; // metres of water in one row of the picture; farther out, a speed would be a guess
/** Seconds of video the readings are about. */
export const WINDOW = 600;
const GAUGE_COLUMNS = [0.15, 0.3, 0.45, 0.6, 0.75, 0.9];
const GAUGE_ROWS = 6;
/** The horizon is looked for this many rows up and down, in this many parts of the width. */
const HORIZON_REACH = 16, BLOCKS = 10;
const MANY = 6; // parts in which the picture has to change at the same line
const TURNED = 9; // rows off at which the camera has been turned, and nothing known about its view holds
const HIDDEN = 180; // seconds for which a camera is trusted to stay as it was

interface Track {
  id: number;
  line: Float32Array;
  seen: Float32Array; // when each column was last seen, -Infinity for never
  first: Float32Array; // when breaking was first seen in each column
  born: number;
  last: number;
  from: number; // mean row at birth of the columns it began with
  moved: number;
  speed: number; // rows a second
  proven: boolean;
  samples: number[];
  wave: Wave | null;
  before: { at: number; line: Float32Array }[]; // where it was, twice a second
  speeds: number[];
}

export class WaveTracker {
  /** The waves of the last ten minutes, oldest first. */
  readonly waves: Wave[] = [];
  /** Share of the water that is white, 0 to 1, or null at the start. */
  white: number | null = null;
  /** The same, for the newest picture alone: it swells and sinks as waves break. */
  whiteNow = 0;
  /** When a front last passed one of the fixed spots. */
  lastPass: number | null = null;
  private tracks: Track[] = [];
  private next = 1;
  private still: Float32Array | null = null; // edges that are always there: rocks, sand, foam lines
  private water: Uint8Array | null = null;
  private seen = 0;
  /** How far the horizon is from where it should be, as a fraction of the picture. Null while it can't be made out. */
  tilt: number | null = null;
  private horizonAt = -Infinity;
  private around: Float32Array | null = null; // brightness above and below the horizon, averaged over time
  private levelAt = -Infinity;
  private past: { at: number; grey: Float32Array }[] = [];
  private started: number | null = null;
  private at = -Infinity;
  private crossings: number[][] = [];

  private readonly view: View;
  constructor(view: View) {
    this.view = view;
  }

  /** Seconds of video looked at. */
  get watched(): number {
    return this.started === null ? 0 : this.at - this.started;
  }

  get crests(): Crest[] {
    const enough = this.view.zoomed ? SHOWN_ZOOMED : SHOWN;
    return this.tracks.filter((t) => t.proven && this.length(t, this.at) >= enough).map((t) => {
      const line = Float32Array.from(t.line, (row, x) => (this.at - t.seen[x]! < 0.7 ? row : NaN));
      return { id: t.id, line, since: t.born, height: t.wave?.height ?? null, speed: t.wave?.speed ?? null };
    });
  }

  /** Metres one row of the picture stands for, upright, on water seen at this row and column. */
  metresPerRow(row: number, column: number, p: Picture): number | null {
    const { horizon, height } = this.view;
    if (!horizon || !height || this.tilt === null) return null;
    const y = this.view.top - this.tilt + ((row + 0.5) / p.rows) * (this.view.bottom - this.view.top);
    const below = y - (horizon[0] + (horizon[1] - horizon[0]) * (column / p.columns));
    // A thing on level ground that reaches up to the horizon is as tall as the camera is high. That holds at any zoom.
    return below > 0.02 ? (height / below) * ((this.view.bottom - this.view.top) / p.rows) : null;
  }

  add(p: Picture): void {
    const { columns: w, rows: h, at } = p;
    if (at <= this.at) return;
    if (this.started === null) this.started = at;
    const dt = this.seen ? Math.min(1, at - this.at) : 0;
    this.at = at;
    this.water ??= outline(this.view, p);
    const water = this.water;
    const grey = smooth(p.grey, w, h);

    if (at - this.horizonAt > 5) this.findHorizon(grey, p);

    // How much brightness varies over the water, so a dull day counts like a clear one.
    let n = 0, sum = 0, squares = 0;
    for (let i = 0; i < grey.length; i++) if (water[i]) { n++; sum += grey[i]!; squares += grey[i]! ** 2; }
    const mean = sum / Math.max(1, n);
    const spread = Math.max(4, Math.sqrt(squares / Math.max(1, n) - mean * mean));

    const edge = this.edges(grey, water, w, h, p, spread);
    this.still ??= new Float32Array(w * h);
    const settle = Math.max(1 / ++this.seen, Math.min(1, dt / 25));
    let foam = 0;
    for (let i = 0; i < edge.length; i++) {
      this.still[i]! += (edge[i]! - this.still[i]!) * settle;
      if (water[i] && grey[i]! > mean + 0.8 * spread) foam++;
    }
    if (n) this.whiteNow = foam / n;
    if (n) this.white = this.white === null ? foam / n : this.white + (foam / n - this.white) * Math.min(1, dt / 5);

    const peaks = this.peaks(edge, w, h);
    const taken = new Uint8Array(w * h);
    for (const track of [...this.tracks].sort((a, b) => a.born - b.born)) this.follow(track, peaks, taken, p, dt, grey);
    this.begin(peaks, taken, p, grey);
    this.tracks = this.tracks.filter((t) => at - t.last < LOST);
    while (this.waves.length && at - this.waves[0]!.at > WINDOW) this.waves.shift();
    for (const passed of this.crossings) while (passed?.length && at - passed[0]! > WINDOW) passed.shift();
    this.past.push({ at, grey });
    while (at - (this.past[1]?.at ?? at) >= NEW_FOAM) this.past.shift();
  }

  /**
   * Heights rest on the horizon, so it is looked for again every few seconds, as cameras get turned. It is the first line
   * from the top where the picture changes along most of its width. Rain makes it soft and noisy, so the brightness around
   * it is averaged over the last looks, and while it is hidden for a short time the camera is taken to be where it was.
   */
  private findHorizon(grey: Float32Array, p: Picture): void {
    this.horizonAt = p.at;
    const { horizon, top, bottom } = this.view;
    if (!horizon) return;
    const { columns: w, rows: h } = p;
    const perRow = (bottom - top) / h;
    const size = 2 * HORIZON_REACH + 1, known = this.around !== null;
    this.around ??= new Float32Array(BLOCKS * size);
    for (let block = 0; block < BLOCKS; block++) {
      const from = Math.floor((block * w) / BLOCKS), to = Math.floor(((block + 1) * w) / BLOCKS);
      const expected = Math.round((horizon[0] + (horizon[1] - horizon[0]) * ((block + 0.5) / BLOCKS) - top) / perRow);
      for (let k = 0; k < size; k++) {
        const y = Math.max(0, Math.min(h - 1, expected - HORIZON_REACH + k));
        let sum = 0;
        for (let x = from; x < to; x++) sum += grey[y * w + x]!;
        const i = block * size + k, now = sum / (to - from);
        this.around[i] = known ? this.around[i]! + (now - this.around[i]!) * 0.35 : now;
      }
    }
    // How much darker or lighter it gets at each line, in every part of the picture's width.
    const steps: { k: number; all: number; parts: number }[] = [];
    for (let k = 3; k <= size - 3; k++) {
      const parts = Array.from({ length: BLOCKS }, (_, block) => {
        const at = (n: number) => this.around![block * size + k + n]!;
        return (at(-1) + at(-2) + at(-3) - at(0) - at(1) - at(2)) / 3;
      });
      const all = parts.reduce((a, b) => a + b, 0) / BLOCKS;
      steps.push({ k, all: Math.abs(all), parts: parts.filter((part) => Math.sign(part) === Math.sign(all) && Math.abs(part) > 1.2).length });
    }
    const clear = steps.filter((step) => step.parts >= MANY);
    const most = Math.max(...clear.map((step) => step.all));
    const first = steps.findIndex((step) => step.parts >= MANY && step.all >= 0.6 * most);
    if (first < 0) {
      if (p.at - this.levelAt > HIDDEN) this.tilt = null;
      return;
    }
    // Rain blurs the horizon downward, so its upper end is the place, not the middle of the change.
    const off = steps[first]!.k - HORIZON_REACH + ((steps[first + 1]?.all ?? 0) > steps[first]!.all ? 1 : 0);
    if (Math.abs(off) > TURNED) { this.tilt = null; return; }
    this.tilt = off * perRow;
    this.levelAt = p.at;
  }

  /** Brightness just above each spot minus just below it, over a distance that grows toward the camera. */
  private edges(grey: Float32Array, water: Uint8Array, w: number, h: number, p: Picture, spread: number): Float32Array {
    const edge = new Float32Array(w * h);
    const rowsAll = h / (this.view.bottom - this.view.top);
    for (let x = 0; x < w; x++) {
      const total = new Float32Array(h + 1);
      for (let y = 0; y < h; y++) total[y + 1] = total[y]! + grey[y * w + x]!;
      const top = this.view.horizon ? this.view.horizon[0] : this.view.top - 0.08;
      for (let y = 0; y < h; y++) {
        if (!water[y * w + x]) continue;
        const below = (this.view.top - top) * rowsAll + y;
        const reach = this.view.zoomed ? Math.round(3 + 5 * (y / h)) : Math.max(2, Math.min(7, Math.round(1.5 + below * 0.022)));
        if (y + 1 - reach < 0 || y + 1 + reach > h) continue;
        edge[y * w + x] = (2 * total[y + 1]! - total[y + 1 - reach]! - total[y + 1 + reach]!) / reach / spread;
      }
    }
    return edge;
  }

  /** The strongest spot of every edge, column by column, less what is always there. */
  private peaks(edge: Float32Array, w: number, h: number): Float32Array {
    const out = new Float32Array(w * h);
    const known = this.seen > 40 ? 0.7 : 0;
    const strength = (i: number) => edge[i]! - known * Math.max(0, this.still![i]!);
    for (let x = 0; x < w; x++) {
      for (let y = 2; y < h - 2; y++) {
        const i = y * w + x;
        const s = strength(i);
        if (s > 0.55 && s >= strength(i - w) && s > strength(i + w) && s >= strength(i - 2 * w) && s > strength(i + 2 * w)) out[i] = s;
      }
    }
    return out;
  }

  private follow(t: Track, peaks: Float32Array, taken: Uint8Array, p: Picture, dt: number, grey: Float32Array): void {
    const { columns: w, rows: h, at } = p;
    const step = t.speed * dt;
    const found = new Float32Array(w).fill(NaN);
    const moves: number[] = [];
    for (let x = 0; x < w; x++) {
      if (at - t.seen[x]! > 1) { t.line[x] = NaN; continue; }
      const guess = t.line[x]! + step;
      const y = strongest(peaks, taken, w, h, x, guess, 2.5);
      if (y < 0) { t.line[x] = guess; continue; }
      found[x] = y;
      moves.push(y - t.line[x]!);
    }
    if (moves.length >= SHORTEST / 2) {
      const shift = median(moves);
      if (dt > 0) t.speed += (Math.max(-1, Math.min(14, shift / dt)) - t.speed) * 0.15;
      t.last = at;
    }
    // Let it grow sideways, one column after the other, as breaking spreads along the crest.
    for (const way of [1, -1]) {
      for (let x = way > 0 ? 1 : w - 2; x > 0 && x < w - 1; x += way) {
        if (!Number.isNaN(found[x]!) || Number.isNaN(found[x - way]!)) continue;
        const y = strongest(peaks, taken, w, h, x, found[x - way]!, LINK);
        if (y >= 0 && (Number.isNaN(t.line[x]!) || Math.abs(t.line[x]! - y) < 3)) found[x] = y;
      }
    }
    this.keep(t, found, taken, p, grey);
    onePiece(t.line, t.seen);
    t.moved = this.advance(t);
    if (!t.proven && at - t.born > PROVEN && t.moved > 1.2 && this.length(t, at) >= SHORTEST) {
      t.proven = true;
      t.wave = { id: t.id, at: t.born, height: null, speed: null };
      this.waves.push(t.wave);
    }
    this.measureSpeed(t, p);
    if (t.wave && t.samples.length >= HEIGHT_SAMPLES) t.wave.height = quantile(t.samples, 0.7);
  }

  /** Where on the water a spot of the picture is: metres to the right of the camera, and out from it. */
  private place(row: number, column: number, p: Picture): [number, number] | null {
    const { zoom, height, horizon, top, bottom } = this.view;
    if (!zoom || !height || !horizon || this.tilt === null) return null;
    const below = top - this.tilt + ((row + 0.5) / p.rows) * (bottom - top) - (horizon[0] + (horizon[1] - horizon[0]) * (column / p.columns));
    if (below < 0.02) return null;
    const out = (height * zoom) / below;
    return [(((column + 0.5) / p.columns - 0.5) * SHAPE * out) / zoom, out];
  }

  /** How fast the front comes in, square to its own line, over the last seconds. */
  private measureSpeed(t: Track, p: Picture): void {
    if (!this.view.zoom || p.at - (t.before.at(-1)?.at ?? -Infinity) < 0.5) return;
    t.before.push({ at: p.at, line: t.line.slice() });
    if (t.before.length > SPEED_STEPS + 1) t.before.shift();
    const old = t.before[0]!;
    const seconds = p.at - old.at;
    if (!t.wave || t.before.length <= SPEED_STEPS) return;
    const spots: [number, number][] = [];
    const comes: { column: number; out: number }[] = [];
    for (let x = 0; x < p.columns; x++) {
      if (Number.isNaN(t.line[x]!) || Number.isNaN(old.line[x]!) || p.at - t.seen[x]! > 0.7) continue;
      const now = this.place(t.line[x]!, x, p), then = this.place(old.line[x]!, x, p);
      if (!now || !then || (now[1] ** 2 / (this.view.height! * this.view.zoom)) * ((this.view.bottom - this.view.top) / p.rows) > COARSEST) continue;
      spots.push(now);
      comes.push({ column: x, out: (then[1] - now[1]) / seconds });
    }
    if (spots.length < SHORTEST) return;
    // The line of the front on the water: out = a + slope * right.
    const mx = spots.reduce((n, s) => n + s[0], 0) / spots.length, my = spots.reduce((n, s) => n + s[1], 0) / spots.length;
    const slope = spots.reduce((n, s) => n + (s[0] - mx) * (s[1] - my), 0) / spots.reduce((n, s) => n + (s[0] - mx) ** 2, 1e-6);
    const straight = comes.map(({ column, out }) => {
      const sideways = (((column + 0.5) / p.columns - 0.5) * SHAPE) / this.view.zoom!;
      return (out * Math.abs(1 - slope * sideways)) / Math.hypot(1, slope);
    });
    t.speeds.push(median(straight));
    if (t.speeds.length >= 3) {
      const speed = median(t.speeds);
      t.wave.speed = speed > 0.8 && speed < 15 ? speed : null;
    }
  }

  private keep(t: Track, found: Float32Array, taken: Uint8Array, p: Picture, grey: Float32Array): void {
    const { columns: w, rows: h, at } = p;
    const tallNow: number[] = [];
    for (let x = 0; x < w; x++) {
      const near: number[] = [];
      for (let j = Math.max(0, x - 2); j <= Math.min(w - 1, x + 2); j++) if (!Number.isNaN(found[j]!)) near.push(found[j]!);
      if (Number.isNaN(found[x]!) || near.length < 3) continue;
      const y = found[x]!;
      const level = median(near);
      const before = t.line[x]!;
      t.line[x] = Number.isNaN(before) ? level : before + (level - before) * 0.5;
      if (t.first[x]! < 0) t.first[x] = at;
      t.seen[x] = at;
      for (let j = Math.max(0, y - 2); j <= Math.min(h - 1, y + 2); j++) taken[j * w + x] = 1;
      this.gauge(x, before, t.line[x]!, p, t);
      // A wave there from the first picture was already breaking: its foam says nothing about its height.
      if (at - t.first[x]! < FOAM_TIME && t.first[x]! - this.started! > 1) {
        const size = this.metresPerRow(y, x, p);
        const old = this.past[0];
        const tall = old && at - old.at >= NEW_FOAM * 0.7 ? foamAbove(grey, old.grey, w, h, x, y) : 0;
        if (size !== null && tall > 0) tallNow.push(tall * size);
      }
    }
    // One picture has one say, so a burst of spray in it can't decide the height.
    if (tallNow.length >= HEIGHT_COLUMNS) t.samples.push(median(tallNow));
  }

  private begin(peaks: Float32Array, taken: Uint8Array, p: Picture, grey: Float32Array): void {
    const { columns: w, rows: h, at } = p;
    const used = taken.slice();
    for (let x0 = 0; x0 < w; x0++) {
      for (let y0 = 0; y0 < h; y0++) {
        if (!peaks[y0 * w + x0] || used[y0 * w + x0]) continue;
        const found = new Float32Array(w).fill(NaN);
        found[x0] = y0;
        used[y0 * w + x0] = 1;
        let count = 1, gap = 0, y = y0;
        for (let x = x0 + 1; x < w && gap < 3; x++) {
          const next = strongest(peaks, used, w, h, x, y, LINK);
          if (next < 0) { gap++; continue; }
          gap = 0;
          y = next;
          found[x] = y;
          used[y * w + x] = 1;
          count++;
        }
        if (count < SHORTEST) continue;
        const never = () => new Float32Array(w).fill(-Infinity);
        const t: Track = {
          id: this.next++, line: new Float32Array(w).fill(NaN), seen: never(), first: never(), born: at, last: at,
          from: 0, moved: 0, speed: 1, proven: false, samples: [], wave: null, before: [], speeds: [],
        };
        this.keep(t, found, taken, p, grey);
        this.origins.set(t, t.line.slice());
        this.tracks.push(t);
      }
    }
  }
  private readonly origins = new WeakMap<Track, Float32Array>();

  /** Rows the front has come toward the beach since it was first seen, in the columns seen both times. */
  private advance(t: Track): number {
    const origin = this.origins.get(t)!;
    const ways: number[] = [];
    for (let x = 0; x < origin.length; x++) if (!Number.isNaN(origin[x]!) && !Number.isNaN(t.line[x]!)) ways.push(t.line[x]! - origin[x]!);
    return ways.length ? median(ways) : t.moved;
  }

  private length(t: Track, at: number): number {
    let n = 0;
    for (const seen of t.seen) if (at - seen < 0.7) n++;
    return n;
  }

  /** Fixed spots in the picture, like wave gauges standing in the water: note when a front passes one. */
  private gauge(x: number, before: number, now: number, p: Picture, t: Track): void {
    const g = GAUGE_COLUMNS.findIndex((c) => Math.round(c * p.columns) === x);
    if (g < 0 || Number.isNaN(before) || !t.proven) return;
    for (let r = 0; r < GAUGE_ROWS; r++) {
      const row = ((r + 1) / (GAUGE_ROWS + 1)) * p.rows;
      if (before >= row || now < row) continue;
      const passed = (this.crossings[r * GAUGE_COLUMNS.length + g] ??= []);
      if (passed.length && p.at - passed.at(-1)! <= 3) continue;
      passed.push(p.at);
      this.lastPass = p.at;
    }
  }

  /** Seconds between breaking waves at one spot, or null until one row of spots has seen enough of them. */
  get between(): number | null {
    let best: number[] = [];
    for (let r = 0; r < GAUGE_ROWS; r++) {
      const gaps: number[] = [];
      for (let g = 0; g < GAUGE_COLUMNS.length; g++) {
        const passed = this.crossings[r * GAUGE_COLUMNS.length + g] ?? [];
        for (let i = 1; i < passed.length; i++) gaps.push(passed[i]! - passed[i - 1]!);
      }
      if (gaps.length > best.length) best = gaps;
    }
    return best.length >= 8 ? median(best) : null;
  }
}

function strongest(peaks: Float32Array, taken: Uint8Array, w: number, h: number, x: number, row: number, reach: number): number {
  let best = -1, most = 0;
  for (let y = Math.max(0, Math.ceil(row - reach)); y <= Math.min(h - 1, Math.floor(row + reach)); y++) {
    const i = y * w + x;
    const s = peaks[i]! / (1 + 0.25 * Math.abs(y - row));
    if (!taken[i] && s > most) { most = s; best = y; }
  }
  return best;
}

/** Rows of white water standing on a front, or 0 when some of it was there before the wave broke. */
function foamAbove(grey: Float32Array, old: Float32Array, w: number, h: number, x: number, y: number): number {
  const at = (row: number) => grey[Math.max(0, Math.min(h - 1, row)) * w + x]!;
  const dark = Math.min(at(y + 1), at(y + 2), at(y + 3));
  const bright = Math.max(at(y), at(y - 1), at(y - 2), at(y - 3));
  const middle = (dark + bright) / 2;
  let top = y + 1;
  while (top > 0 && at(top) < middle) top--;
  let n = 0;
  while (top - n > 0 && at(top - n) >= middle) {
    if (old[(top - n) * w + x]! >= middle) return 0;
    n++;
  }
  return top - n > 0 ? n : 0;
}

/** A crest has no steps in it. Where two were joined by mistake, the longer piece is kept. */
function onePiece(line: Float32Array, seen: Float32Array): void {
  const pieces: number[][] = [];
  let last = -1;
  for (let x = 0; x < line.length; x++) {
    if (Number.isNaN(line[x]!)) continue;
    if (last >= 0 && x - last < 9 && Math.abs(line[x]! - line[last]!) <= 2 + (x - last) * 0.5) pieces.at(-1)!.push(x);
    else pieces.push([x]);
    last = x;
  }
  if (pieces.length < 2) return;
  const keep = pieces.reduce((a, b) => (b.length > a.length ? b : a));
  for (const piece of pieces) if (piece !== keep) for (const x of piece) { line[x] = NaN; seen[x] = -Infinity; }
}

function smooth(grey: Uint8Array | Uint8ClampedArray, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      out[i] = (grey[i - (x ? 1 : 0)]! + 2 * grey[i]! + grey[i + (x < w - 1 ? 1 : 0)]!) / 4;
    }
  }
  return out;
}

/** What people call the wave height: the average of the highest third. Null until there are enough waves to say. */
export function typicalHeight(waves: Wave[]): number | null {
  const heights = waves.flatMap((w) => w.height ?? []).sort((a, b) => b - a);
  if (heights.length < 9) return null;
  const third = heights.slice(0, Math.ceil(heights.length / 3));
  return third.reduce((a, b) => a + b, 0) / third.length;
}

/** Which spots of the picture are inside the outline. */
function outline({ water: points, top, bottom }: View, p: Picture): Uint8Array {
  const inside = new Uint8Array(p.columns * p.rows);
  for (let r = 0; r < p.rows; r++) {
    const y = top + ((r + 0.5) / p.rows) * (bottom - top);
    for (let c = 0; c < p.columns; c++) {
      const x = (c + 0.5) / p.columns;
      let odd = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [ax, ay] = points[i]!, [bx, by] = points[j]!;
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
      }
      inside[r * p.columns + c] = odd ? 1 : 0;
    }
  }
  return inside;
}

/** The middle speed of the waves, or null until there are enough. */
export function typicalSpeed(waves: Wave[]): number | null {
  const speeds = waves.flatMap((w) => w.speed ?? []);
  return speeds.length < 5 ? null : quantile(speeds, 0.5);
}

export function quantile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
}
const median = (values: number[]) => quantile(values, 0.5);
