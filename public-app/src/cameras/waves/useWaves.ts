import { useEffect, useRef, useState, type RefObject } from 'react';
import { COLUMNS, typicalHeight, WaveTracker, type Crest, type View, type Wave } from './track';

/** Pictures looked at in a second. More would not follow the waves any better. */
const RATE = 8;
/** The rows of a full picture. All cameras send 720. */
const FULL = 720;

export interface Seen {
  /** Seconds of video looked at. */
  watched: number;
  crests: number;
  between: number | null;
  white: number | null;
  height: number | null;
  /** False while the horizon can't be found, which heights need. */
  level: boolean;
  /** With the clock time each was first seen, to within the stream's delay. */
  waves: (Wave & { time: number })[];
}
export const NOTHING: Seen = { watched: 0, crests: 0, between: null, white: null, height: null, level: false, waves: [] };

type Player = HTMLVideoElement & { requestVideoFrameCallback?: (then: () => void) => number; cancelVideoFrameCallback?: (id: number) => void };

/** Follow the waves in a playing video, draw them on the canvas over it, and say once a second what was seen. */
export function useWaves(video: RefObject<HTMLVideoElement | null>, view: View | undefined, on: boolean, format: (metres: number) => string) {
  const overlay = useRef<HTMLCanvasElement>(null);
  const [seen, setSeen] = useState<Seen>(NOTHING);
  const say = useRef(format);
  say.current = format;

  useEffect(() => {
    setSeen(NOTHING);
    const player = video.current as Player | null;
    if (!on || !view || !player) return;
    const rows = Math.round((view.bottom - view.top) * FULL);
    const small = Object.assign(document.createElement('canvas'), { width: COLUMNS, height: rows });
    const pen = small.getContext('2d', { willReadFrequently: true })!;
    pen.imageSmoothingQuality = 'high';
    let tracker = new WaveTracker(view);
    let last = -Infinity, told = 0, stopped = false, frame = 0;
    let trail: Crest[][] = [];

    const look = () => {
      const at = player.currentTime;
      if (at < last - 0.5) { // the video went back to its start
        tracker = new WaveTracker(view);
        trail = [];
        last = -Infinity;
      }
      if (player.readyState < 2 || at - last < 1 / RATE - 0.01) return;
      last = at;
      const { videoWidth: w, videoHeight: h } = player;
      pen.drawImage(player, 0, view.top * h, w, (view.bottom - view.top) * h, 0, 0, COLUMNS, rows);
      const colors = pen.getImageData(0, 0, COLUMNS, rows).data;
      const grey = new Uint8Array(COLUMNS * rows);
      for (let i = 0, j = 0; i < grey.length; i++, j += 4) grey[i] = (colors[j]! * 77 + colors[j + 1]! * 150 + colors[j + 2]! * 29) >> 8;
      tracker.add({ grey, columns: COLUMNS, rows, at });
      const crests = tracker.crests;
      trail = [...trail, crests].slice(-6);
      if (overlay.current) draw(overlay.current, w / h, view, rows, trail, say.current);
      if (at - told > 1 || at < told) {
        told = at;
        const now = Date.now();
        setSeen({
          watched: tracker.watched, crests: crests.length, between: tracker.between, white: tracker.white, height: typicalHeight(tracker.waves), level: tracker.tilt !== null,
          waves: tracker.waves.map((wave) => ({ ...wave, time: now - (at - wave.at) * 1000 })),
        });
      }
    };
    const wait = () => {
      const then = () => {
        if (stopped) return;
        try {
          look();
        } catch {
          stopped = true; // a browser that won't let the picture be read: the video simply plays on
          return;
        }
        wait();
      };
      frame = player.requestVideoFrameCallback ? player.requestVideoFrameCallback(then) : requestAnimationFrame(then);
    };
    wait();
    return () => {
      stopped = true;
      if (player.cancelVideoFrameCallback) player.cancelVideoFrameCallback(frame);
      else cancelAnimationFrame(frame);
    };
  }, [on, view, video]);
  return { overlay, seen };
}

/** Lines over the video. A wave whose height could be read is yellow and says it. */
function draw(canvas: HTMLCanvasElement, shape: number, view: View, rows: number, trail: Crest[][], format: (metres: number) => string) {
  const { clientWidth: cw, clientHeight: ch } = canvas;
  const sharp = Math.min(2, devicePixelRatio);
  if (canvas.width !== Math.round(cw * sharp) || canvas.height !== Math.round(ch * sharp)) Object.assign(canvas, { width: Math.round(cw * sharp), height: Math.round(ch * sharp) });
  const pen = canvas.getContext('2d')!;
  pen.setTransform(sharp, 0, 0, sharp, 0, 0);
  pen.clearRect(0, 0, cw, ch);
  // The video keeps its shape inside the box, so there can be bars beside or above it.
  const w = Math.min(cw, ch * shape), h = w / shape;
  const left = (cw - w) / 2, top = (ch - h) / 2;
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
      pen.strokeStyle = crest.height === null ? '#7de8ff' : '#ffd166';
      pen.lineWidth = fine ? 1.5 : 2.5;
      pen.stroke(path);
      pen.globalAlpha = 1;
    }
  });

  const labels: [number, number][] = [];
  pen.font = `700 ${fine ? 12 : 14}px system-ui, sans-serif`;
  pen.textBaseline = 'middle';
  for (const crest of trail.at(-1)!) {
    if (crest.height === null) continue;
    const there = [...crest.line.keys()].filter((c) => !Number.isNaN(crest.line[c]!));
    const c = there[there.length >> 1];
    if (c === undefined) continue;
    const text = `~${format(crest.height)}`;
    const wide = pen.measureText(text).width + 12;
    const [lx, ly] = [Math.max(left + 2, Math.min(left + w - wide - 2, x(c) - wide / 2)), y(crest.line[c]!) - 16];
    if (labels.some(([a, b]) => Math.abs(a - lx) < wide + 4 && Math.abs(b - ly) < 24)) continue;
    labels.push([lx, ly]);
    pen.fillStyle = 'rgb(6 24 42 / 0.85)';
    pen.fillRect(lx, ly - 11, wide, 22);
    pen.fillStyle = '#ffd166';
    pen.fillText(text, lx + 6, ly + 1);
  }
}
