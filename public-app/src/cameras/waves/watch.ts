// Follows the waves in a playing video and draws what it finds, on the page and, when asked, into a recording.
import { COLUMNS, typicalHeight, typicalSpeed, WaveTracker, type Crest, type View, type Wave } from './track';

/** Pictures looked at in a second. More would not follow the waves any better. */
const RATE = 8;
/** The rows of a full picture. All cameras send 720. */
const FULL = 720;
/** Seconds of the pulse line under the numbers. */
const PULSE = 45;

export interface Seen {
  /** Seconds of video looked at. */
  watched: number;
  crests: number;
  between: number | null;
  white: number | null;
  height: number | null;
  speed: number | null;
  /** False while the horizon can't be found, which heights and speeds need. */
  level: boolean;
  /** With the clock time each was first seen, to within the stream's delay. */
  waves: (Wave & { time: number })[];
}
export const NOTHING: Seen = { watched: 0, crests: 0, between: null, white: null, height: null, speed: null, level: false, waves: [] };

/** How numbers are written, so the drawing follows the visitor's units. */
export interface Words { height: (metres: number) => string; speed: (metresASecond: number) => string }

type Player = HTMLVideoElement & { requestVideoFrameCallback?: (then: () => void) => number; cancelVideoFrameCallback?: (id: number) => void };

export class WaveWatch {
  /** Where the lines and numbers go on the page. */
  overlay: HTMLCanvasElement | null = null;
  /** A canvas that gets the video and the drawing together, for a recording. */
  record: HTMLCanvasElement | null = null;
  words: Words;
  private readonly player: Player;
  private readonly view: View;
  private readonly tell: (seen: Seen) => void;
  private readonly small: HTMLCanvasElement;
  private readonly pen: CanvasRenderingContext2D;
  private readonly rows: number;
  private tracker: WaveTracker;
  private trail: Crest[][] = [];
  private pulse: { at: number; white: number }[] = [];
  private last = -Infinity;
  private told = -Infinity;
  private stopped = false;
  private frame = 0;

  constructor(player: HTMLVideoElement, view: View, words: Words, tell: (seen: Seen) => void) {
    this.player = player;
    this.view = view;
    this.words = words;
    this.tell = tell;
    this.rows = Math.round((view.bottom - view.top) * FULL);
    this.small = Object.assign(document.createElement('canvas'), { width: COLUMNS, height: this.rows });
    this.pen = this.small.getContext('2d', { willReadFrequently: true })!;
    this.pen.imageSmoothingQuality = 'high';
    this.tracker = new WaveTracker(view);
    this.wait();
  }

  stop(): void {
    this.stopped = true;
    if (this.player.cancelVideoFrameCallback) this.player.cancelVideoFrameCallback(this.frame);
    else cancelAnimationFrame(this.frame);
  }

  private wait(): void {
    const then = () => {
      if (this.stopped) return;
      try {
        this.look();
      } catch {
        this.stopped = true; // a browser that won't let the picture be read: the video simply plays on
        return;
      }
      this.wait();
    };
    this.frame = this.player.requestVideoFrameCallback ? this.player.requestVideoFrameCallback(then) : requestAnimationFrame(then);
  }

  private look(): void {
    const { player, view, rows } = this;
    const at = player.currentTime;
    if (at < this.last - 0.5) { // the video went back to its start
      this.tracker = new WaveTracker(view);
      this.trail = [];
      this.pulse = [];
      this.last = this.told = -Infinity;
    }
    if (player.readyState < 2) return;
    const { videoWidth: w, videoHeight: h } = player;
    const fresh = at - this.last >= 1 / RATE - 0.01;
    if (fresh) {
      this.last = at;
      this.pen.drawImage(player, 0, view.top * h, w, (view.bottom - view.top) * h, 0, 0, COLUMNS, rows);
      const colors = this.pen.getImageData(0, 0, COLUMNS, rows).data;
      const grey = new Uint8Array(COLUMNS * rows);
      for (let i = 0, j = 0; i < grey.length; i++, j += 4) grey[i] = (colors[j]! * 77 + colors[j + 1]! * 150 + colors[j + 2]! * 29) >> 8;
      this.tracker.add({ grey, columns: COLUMNS, rows, at });
      this.trail = [...this.trail, this.tracker.crests].slice(-6);
      this.pulse.push({ at, white: this.tracker.whiteNow });
      while (at - this.pulse[0]!.at > PULSE) this.pulse.shift();
      if (this.overlay) this.onPage(this.overlay, w / h);
      if (at - this.told > 1) {
        this.told = at;
        this.tell(this.seen());
      }
    }
    if (this.record) {
      const pen = this.record.getContext('2d')!;
      const { width, height } = this.record;
      pen.drawImage(player, 0, 0, width, height);
      this.draw(pen, { left: 0, top: 0, w: width, h: height });
    }
  }

  private seen(): Seen {
    const { tracker } = this;
    const now = Date.now();
    return {
      watched: tracker.watched, crests: this.trail.at(-1)?.length ?? 0, between: tracker.between, white: tracker.white,
      height: typicalHeight(tracker.waves), speed: typicalSpeed(tracker.waves), level: tracker.tilt !== null,
      waves: tracker.waves.map((wave) => ({ ...wave, time: now - (this.last - wave.at) * 1000 })),
    };
  }

  private onPage(canvas: HTMLCanvasElement, shape: number): void {
    const { clientWidth: cw, clientHeight: ch } = canvas;
    const sharp = Math.min(2, devicePixelRatio);
    const [width, height] = [Math.round(cw * sharp), Math.round(ch * sharp)];
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    const pen = canvas.getContext('2d')!;
    pen.setTransform(sharp, 0, 0, sharp, 0, 0);
    pen.clearRect(0, 0, cw, ch);
    // The video keeps its shape inside the box, so there can be bars beside or above it.
    const w = Math.min(cw, ch * shape), h = w / shape;
    this.draw(pen, { left: (cw - w) / 2, top: (ch - h) / 2, w, h });
  }

  private draw(pen: CanvasRenderingContext2D, box: Box): void {
    if (!this.trail.length) return;
    lines(pen, box, this.view, this.rows, this.trail, this.words);
    if (box.w >= 600) this.numbers(pen, box); // on a phone they are under the video
  }

  /** Four numbers that move with the sea, and the pulse of white water, in the lower left corner. */
  private numbers(pen: CanvasRenderingContext2D, { left, top, w, h }: Box): void {
    const { tracker, last } = this;
    const scale = Math.min(1.25, w / 1000);
    const newest = (read: (wave: Wave) => number | null) => {
      const wave = tracker.waves.findLast((one) => read(one) !== null);
      return wave && last - wave.at < 60 ? read(wave) : null;
    };
    const [speed, tall] = [newest((one) => one.speed), newest((one) => one.height)];
    const items: [string, string][] = [
      ['Since the last wave', tracker.lastPass === null ? '–' : `${Math.max(0, last - tracker.lastPass).toFixed(1)} s`],
      ['White water', `${Math.round(tracker.whiteNow * 100)}%`],
    ];
    if (this.view.zoom) items.unshift(['Newest speed, est.', speed === null ? '–' : `~${this.words.speed(speed)}`]);
    if (this.view.height) items.unshift(['Newest height, est.', tall === null ? '–' : `~${this.words.height(tall)}`]);
    const [cell, high] = [138 * scale, 104 * scale];
    const wide = cell * items.length + 14 * scale;
    const [x0, y0] = [left + 14 * scale, top + h - high - 14 * scale];
    pen.fillStyle = 'rgb(6 24 42 / 0.8)';
    pen.beginPath();
    pen.roundRect(x0, y0, wide, high, 6 * scale);
    pen.fill();
    pen.textAlign = 'left';
    pen.textBaseline = 'alphabetic';
    items.forEach(([name, value], i) => {
      const x = x0 + 14 * scale + i * cell;
      pen.fillStyle = '#b9d3e0';
      pen.font = `400 ${12 * scale}px system-ui, sans-serif`;
      pen.fillText(name, x, y0 + 20 * scale);
      pen.fillStyle = name.includes('est.') ? '#ffd166' : '#fff';
      pen.font = `700 ${25 * scale}px system-ui, sans-serif`;
      pen.fillText(value, x, y0 + 48 * scale);
    });
    if (this.pulse.length < 8) return;
    const values = this.pulse.map((p) => p.white);
    const [low, high2] = [Math.min(...values), Math.max(...values)];
    const px = (at: number) => x0 + wide - 14 * scale - ((last - at) / PULSE) * (wide - 28 * scale);
    const py = (white: number) => y0 + high - 12 * scale - ((white - low) / Math.max(0.03, high2 - low)) * 26 * scale;
    pen.beginPath();
    this.pulse.forEach((p, i) => (i ? pen.lineTo(px(p.at), py(p.white)) : pen.moveTo(px(p.at), py(p.white))));
    pen.strokeStyle = '#7de8ff';
    pen.lineWidth = 2 * scale;
    pen.stroke();
    const end = this.pulse.at(-1)!;
    pen.beginPath();
    pen.arc(px(end.at), py(end.white), 4 * scale, 0, 7);
    pen.fillStyle = '#fff';
    pen.fill();
  }
}

interface Box { left: number; top: number; w: number; h: number }

/** A line on every front. One whose height or speed could be worked out is yellow and says it. */
function lines(pen: CanvasRenderingContext2D, { left, top, w, h }: Box, view: View, rows: number, trail: Crest[][], words: Words): void {
  const x = (column: number) => left + ((column + 0.5) / COLUMNS) * w;
  const y = (row: number) => top + (view.top + ((row + 0.5) / rows) * (view.bottom - view.top)) * h;
  const shown = new Set(trail.at(-1)!.map((c) => c.id));
  const fine = w < 600; // a phone

  pen.lineJoin = pen.lineCap = 'round';
  trail.forEach((crests, age) => {
    const newest = age === trail.length - 1;
    for (const crest of crests) {
      if (!shown.has(crest.id)) continue;
      const path = new Path2D();
      let before = -Infinity;
      crest.line.forEach((row, c) => {
        if (Number.isNaN(row)) return;
        if (c - before > 4) path.moveTo(x(c), y(row));
        else path.lineTo(x(c), y(row));
        before = c;
      });
      if (newest) {
        pen.strokeStyle = 'rgb(3 14 25 / 0.55)';
        pen.lineWidth = fine ? 3 : 5;
        pen.stroke(path);
      }
      pen.globalAlpha = newest ? 1 : 0.12;
      pen.strokeStyle = crest.height === null && crest.speed === null ? '#7de8ff' : '#ffd166';
      pen.lineWidth = fine ? 1.5 : 2.5;
      pen.stroke(path);
      pen.globalAlpha = 1;
    }
  });

  const labels: [number, number, number][] = [];
  const size = fine ? 11 : 13;
  pen.font = `700 ${size}px system-ui, sans-serif`;
  pen.textBaseline = 'middle';
  pen.textAlign = 'left';
  // The longest lines get their label first; one that would lie over another is left out.
  const length = (c: Crest) => c.line.reduce((n, row) => n + (Number.isNaN(row) ? 0 : 1), 0);
  for (const crest of [...trail.at(-1)!].sort((a, b) => length(b) - length(a))) {
    const text = [crest.height !== null && `~${words.height(crest.height)}`, crest.speed !== null && `~${words.speed(crest.speed)}`].filter(Boolean).join(', ');
    const there = [...crest.line.keys()].filter((c) => !Number.isNaN(crest.line[c]!));
    const c = there[there.length >> 1];
    if (!text || c === undefined) continue;
    const wide = pen.measureText(text).width + 10, high = size + 7;
    const lx = Math.max(left + 2, Math.min(left + w - wide - 2, x(c) - wide / 2)), ly = y(crest.line[c]!) - high * 0.8;
    if (labels.some(([a, b, n]) => lx < a + n + 4 && a < lx + wide + 4 && Math.abs(b - ly) < high + 2)) continue;
    labels.push([lx, ly, wide]);
    pen.fillStyle = 'rgb(6 24 42 / 0.85)';
    pen.fillRect(lx, ly - high / 2, wide, high);
    pen.fillStyle = '#ffd166';
    pen.fillText(text, lx + 5, ly + 1);
  }
}
