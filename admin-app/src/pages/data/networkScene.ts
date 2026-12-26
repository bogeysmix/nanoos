// Draws the network on a canvas and moves it. The page around it (Network.tsx) says what is chosen and shows the words.
//
// TWO ARRANGEMENTS of the same points: "web", where linked things pull each other close, and "coast", where every
// station sits at its real place between the sources it comes from and what uses it. Points glide from one to the other.
import { easeCubicInOut, forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, select, zoom, zoomIdentity, type Simulation, type ZoomBehavior, type ZoomTransform } from 'd3';
import type { NetworkLink, NetworkNode } from '@nanoos/shared';
import coastline from '../../../frame/coast.json';

export type View = 'web' | 'coast';
/** Water temperature, waves, water level. Checked for color-blind readers on the dark water, in any pairing. */
export const COLORS: Record<string, string> = { temperature: '#e76624', waves: '#00a888', level: '#338ced' };  // a fourth, for weather, could not be told apart by everyone, so it is plain
const PLAIN = '#a9c3d3';
const USES = '#e8d9a8';
const INK = '#eef6fb';
const GLIDE = 1100;

export interface Point extends NetworkNode { x: number; y: number; vx?: number; vy?: number; fx?: number | null; fy?: number | null; r: number; coast: [number, number] }
interface Line { source: Point; target: Point; kind: NetworkLink['kind'] }

const DISTANCE: Record<NetworkLink['kind'], number> = { provides: 90, station: 46, measures: 170, feeds: 200, near: 60 };
const PULL: Record<NetworkLink['kind'], number> = { provides: 0.5, station: 0.6, measures: 0.12, feeds: 0.08, near: 0.01 };
const SOUTH = 31;
const NORTH = 49.6;
const PER_DEGREE = 52;
const project = (lon: number, lat: number): [number, number] => [(lon + 122.5) * PER_DEGREE * Math.cos((41 * Math.PI) / 180), ((NORTH + SOUTH) / 2 - lat) * PER_DEGREE];

function radius(node: NetworkNode) {
  if (node.kind === 'source') return 15 + Math.min(12, Math.log10(1 + (node.bytes ?? 0) / 1e5) * 4.5);
  if (node.kind === 'station') return 4 + Math.min(3.5, Math.sqrt((node.readings ?? 0) / 4000));
  return { provider: 9, measure: 20, dashboard: 9, site: 14 }[node.kind];
}

/** Hubs in columns on either side of the coast, each beside what it is linked to. */
function placeOnCoast(points: Point[], lines: Line[]) {
  const linked = (point: Point) => lines.filter((l) => l.kind !== 'near' && (l.source === point || l.target === point)).map((l) => (l.source === point ? l.target : l.source));
  const column = (kinds: Point['kind'][], x: number, gap: number) => {
    const those = points.filter((p) => kinds.includes(p.kind)).map((point) => {
      const near = linked(point).filter((other) => other.coast[1]);
      return { point, y: near.length ? near.reduce((sum, other) => sum + other.coast[1], 0) / near.length : 0 };
    }).sort((a, b) => a.y - b.y);
    const apart = Math.min(gap, 900 / Math.max(those.length, 1));
    those.forEach(({ point }, i) => { point.coast = [x, (i - (those.length - 1) / 2) * apart]; });
  };
  // Stations at one place are nudged apart so that each can be seen and touched.
  const placed = points.filter((p) => p.kind === 'station').map((point) => {
    const [x, y] = point.lat != null && point.lon != null ? project(point.lon, point.lat) : [-330, 0];
    return { point, x, y, home: [x, y] as const, r: point.r };
  });
  forceSimulation(placed).force('x', forceX<(typeof placed)[0]>((d) => d.home[0]).strength(0.5)).force('y', forceY<(typeof placed)[0]>((d) => d.home[1]).strength(0.5))
    .force('apart', forceCollide<(typeof placed)[0]>((d) => d.r + 1.5)).stop().tick(120);
  for (const { point, x, y } of placed) point.coast = [x, y];
  column(['source'], -430, 105);
  column(['provider'], -640, 105);
  column(['measure'], 330, 190);
  column(['site', 'dashboard'], 540, 70);
}

export class Scene {
  points: Point[] = [];
  private lines: Line[] = [];
  private sim: Simulation<Point, undefined>;
  private zoomer: ZoomBehavior<HTMLCanvasElement, unknown>;
  private at: ZoomTransform = zoomIdentity;
  private view: View;
  private glide: { start: number; from: Map<Point, [number, number]>; coast: number } | null = null;
  private web = new Map<Point, [number, number]>();
  private lit: Set<string> | null = null;
  private chosen: string | null = null;
  private hovered: Point | null = null;
  private hidden = new Set<string>();
  private coast: number; // 1 with the land showing, 0 without
  private width = 0;
  private height = 0;
  private frame = 0;
  private ownView = false; // the reader has moved the picture, so it is no longer fitted for them
  private still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private glow = new Map<string, HTMLCanvasElement>();
  private land = new Path2D();
  private watch: ResizeObserver;

  constructor(private canvas: HTMLCanvasElement, nodes: NetworkNode[], links: NetworkLink[], view: View, private say: { hover(id: string | null): void; choose(id: string | null): void }) {
    this.view = view;
    this.coast = view === 'coast' ? 1 : 0;
    this.points = nodes.map((node, i) => {
      const r = radius(node);
      const out = node.kind === 'station' ? 260 : 160;
      return { ...node, r, x: Math.cos(i * 2.4) * out, y: Math.sin(i * 2.4) * out, coast: [0, 0] };
    });
    const byId = new Map(this.points.map((point) => [point.id, point]));
    this.lines = links.flatMap((link) => {
      const [source, target] = [byId.get(link.start), byId.get(link.end)];
      return source && target ? [{ source, target, kind: link.kind }] : [];
    });
    placeOnCoast(this.points, this.lines);
    for (const land of coastline) for (const ring of land.rings) {
      ring.forEach(([lon, lat], i) => { const [x, y] = project(lon!, lat!); if (i) this.land.lineTo(x, y); else this.land.moveTo(x, y); });
      this.land.closePath();
    }

    this.sim = forceSimulation(this.points)
      .force('link', forceLink<Point, Line>(this.lines).distance((l) => DISTANCE[l.kind] + (l.kind === 'station' ? l.source.r : 0)).strength((l) => PULL[l.kind]))
      .force('charge', forceManyBody<Point>().strength((p) => (p.kind === 'station' ? -34 : p.kind === 'source' ? -900 : -420)).distanceMax(700))
      .force('apart', forceCollide<Point>((p) => p.r + (p.kind === 'station' ? 3 : 34)))
      .force('x', forceX<Point>(0).strength(0.03))
      .force('y', forceY<Point>(0).strength(0.055))
      .stop();
    this.sim.tick(320);
    this.sim.on('tick', () => this.draw());
    for (const point of this.points) this.web.set(point, [point.x, point.y]);
    if (view === 'coast') for (const point of this.points) [point.x, point.y] = point.coast;

    this.zoomer = zoom<HTMLCanvasElement, unknown>().scaleExtent([0.15, 6])
      .filter((event: MouseEvent) => !event.button && !(event.type !== 'wheel' && this.dragging))
      .on('zoom', (event) => {
        if (event.sourceEvent) this.ownView = true;
        this.at = event.transform;
        this.draw();
      });
    // Before the zoom's own listeners, so that taking hold of a point does not move the whole picture.
    canvas.addEventListener('pointerdown', this.press);
    canvas.addEventListener('pointermove', this.move);
    canvas.addEventListener('pointerup', this.release);
    canvas.addEventListener('pointercancel', this.release);
    canvas.addEventListener('pointerleave', this.leave);
    select(canvas).call(this.zoomer).on('dblclick.zoom', null);
    this.watch = new ResizeObserver(() => this.resize());
    this.watch.observe(canvas);
  }

  destroy() {
    this.sim.stop();
    this.watch.disconnect();
    cancelAnimationFrame(this.frame);
    this.frame = -1;
    select(this.canvas).on('.zoom', null);
    this.canvas.removeEventListener('pointerdown', this.press);
    this.canvas.removeEventListener('pointermove', this.move);
    this.canvas.removeEventListener('pointerup', this.release);
    this.canvas.removeEventListener('pointercancel', this.release);
    this.canvas.removeEventListener('pointerleave', this.leave);
  }

  // ---------- What the page asks for ----------
  light(chosen: string | null, lit: Set<string> | null) {
    this.chosen = chosen;
    this.lit = lit;
    this.draw();
  }

  hide(kinds: Set<string>) {
    this.hidden = kinds;
    this.draw();
  }

  show(view: View) {
    if (view === this.view) return;
    if (this.view === 'web' && !this.glide) for (const point of this.points) this.web.set(point, [point.x, point.y]);
    this.sim.stop();
    this.view = view;
    this.ownView = false;
    this.glide = { start: performance.now(), from: new Map(this.points.map((p) => [p, [p.x, p.y]])), coast: this.coast };
    this.fit(true);
    this.draw();
  }

  zoomBy(factor: number) {
    this.ownView = true;
    select(this.canvas).transition().duration(this.still ? 0 : 250).call(this.zoomer.scaleBy, factor);
  }

  fit(slowly = false) {
    this.ownView = false;
    const ends = this.points.filter((p) => !this.hidden.has(p.kind)).map((p) => ({ p, at: this.view === 'coast' ? p.coast : this.glide || this.at === zoomIdentity ? this.web.get(p)! : [p.x, p.y] as [number, number] }));
    if (!ends.length || !this.width) return;
    const [x0, x1] = [Math.min(...ends.map(({ p, at }) => at[0] - p.r)), Math.max(...ends.map(({ p, at }) => at[0] + p.r))];
    const [y0, y1] = [Math.min(...ends.map(({ p, at }) => at[1] - p.r)), Math.max(...ends.map(({ p, at }) => at[1] + p.r))];
    const side = Math.min(90, this.width * 0.1); // room for the names at the edges
    const scale = Math.min((this.width - side * 2) / (x1 - x0), (this.height - 135) / (y1 - y0), 1.8);
    const to = zoomIdentity.translate(this.width / 2, this.height / 2).scale(scale).translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
    const canvas = select(this.canvas);
    if (slowly && !this.still) canvas.transition().duration(GLIDE).ease(easeCubicInOut).call(this.zoomer.transform, to);
    else canvas.call(this.zoomer.transform, to);
  }

  // ---------- Pointer ----------
  private dragging: { point: Point; x: number; y: number; moved: boolean } | null = null;
  private pressed: { x: number; y: number } | null = null;

  private find(event: PointerEvent): Point | null {
    const box = this.canvas.getBoundingClientRect();
    const [x, y] = this.at.invert([event.clientX - box.left, event.clientY - box.top]);
    const reach = (event.pointerType === 'touch' ? 20 : 8) / this.at.k;
    let best: Point | null = null;
    let least = Infinity;
    for (const point of this.points) {
      if (this.hidden.has(point.kind)) continue;
      const away = Math.hypot(point.x - x, point.y - y) - point.r;
      if (away < reach && away < least) { best = point; least = away; }
    }
    return best;
  }

  private press = (event: PointerEvent) => {
    if (event.button || this.glide) return;
    this.pressed = { x: event.clientX, y: event.clientY };
    const point = this.find(event);
    if (!point) return;
    this.dragging = { point, x: event.clientX, y: event.clientY, moved: false };
    this.canvas.setPointerCapture(event.pointerId);
  };

  private move = (event: PointerEvent) => {
    const held = this.dragging;
    if (held) {
      if (!held.moved && Math.hypot(event.clientX - held.x, event.clientY - held.y) < 5) return;
      if (this.view === 'coast') return; // a station stays at its real place
      const box = this.canvas.getBoundingClientRect();
      const [x, y] = this.at.invert([event.clientX - box.left, event.clientY - box.top]);
      if (!held.moved) this.sim.alphaTarget(0.25).restart();
      held.moved = true;
      held.point.fx = x;
      held.point.fy = y;
      return;
    }
    if (event.pointerType === 'touch') return;
    const over = this.find(event);
    if (over !== this.hovered) {
      this.hovered = over;
      this.canvas.style.cursor = over ? 'pointer' : 'grab';
      this.say.hover(over?.id ?? null);
      this.draw();
    }
  };

  private release = (event: PointerEvent) => {
    const held = this.dragging;
    const still = this.pressed && Math.hypot(event.clientX - this.pressed.x, event.clientY - this.pressed.y) < 5;
    this.dragging = this.pressed = null;
    if (held?.moved) {
      this.sim.alphaTarget(0);
      held.point.fx = held.point.fy = null;
    } else if (still && event.type === 'pointerup') this.say.choose(held?.point.id ?? null);
  };

  private leave = () => {
    if (!this.hovered || this.dragging) return;
    this.hovered = null;
    this.say.hover(null);
    this.draw();
  };

  // ---------- Drawing ----------
  private resize() {
    const { clientWidth, clientHeight } = this.canvas;
    if (!clientWidth || !clientHeight) return;
    this.width = clientWidth;
    this.height = clientHeight;
    const dense = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(clientWidth * dense);
    this.canvas.height = Math.round(clientHeight * dense);
    if (!this.ownView) this.fit();
    this.draw();
  }

  /** Asks for a frame. One is drawn however often this is called before it. */
  private draw() {
    if (!this.frame) this.frame = requestAnimationFrame((now) => { this.frame = 0; this.paint(now); });
  }

  private paint(now: number) {
    const pen = this.canvas.getContext('2d')!;
    if (this.glide) {
      const done = this.still ? 1 : Math.min(1, Math.max(0, now - this.glide.start) / GLIDE);
      const eased = easeCubicInOut(done);
      for (const point of this.points) {
        const [fromX, fromY] = this.glide.from.get(point)!;
        const [x, y] = this.view === 'coast' ? point.coast : this.web.get(point)!;
        point.x = fromX + (x - fromX) * eased;
        point.y = fromY + (y - fromY) * eased;
        point.vx = point.vy = 0;
      }
      this.coast = this.glide.coast + ((this.view === 'coast' ? 1 : 0) - this.glide.coast) * eased;
      if (done === 1) this.glide = null;
    }
    const dense = this.canvas.width / this.width;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, this.canvas.width, this.canvas.height);
    pen.setTransform(dense * this.at.k, 0, 0, dense * this.at.k, dense * this.at.x, dense * this.at.y);
    if (this.coast > 0.01) {
      pen.globalAlpha = this.coast;
      const [inland] = project(-115, 0);
      const fade = (color: string) => { // the shapes are cut off at 114 W, which is no coast
        const made = pen.createLinearGradient(inland - 190, 0, inland, 0);
        made.addColorStop(0, color);
        made.addColorStop(1, `${color}00`);
        return made;
      };
      pen.fillStyle = fade('#12374f');
      pen.strokeStyle = fade('#3d6f8f');
      pen.lineWidth = 1 / this.at.k;
      pen.fill(this.land);
      pen.stroke(this.land);
      pen.globalAlpha = 1;
    }
    this.paintLines(pen, now);
    for (const point of this.points) if (!this.hidden.has(point.kind)) this.paintPoint(pen, point);
    pen.setTransform(dense, 0, 0, dense, 0, 0);
    this.paintNames(pen);
    if (this.glide || (this.lit && !this.still)) this.draw();
  }

  private bright = (point: Point) => !this.lit || this.lit.has(point.id);

  private paintLines(pen: CanvasRenderingContext2D, now: number) {
    const thin = 1 / this.at.k;
    const pulses: [number, number, string][] = [];
    const quiet = Math.min(0.35, 30 / this.lines.filter((l) => l.kind === 'near').length);  // hundreds of them would hide the rest
    this.lines.forEach((line, i) => {
      const { source: a, target: b, kind } = line;
      if (this.hidden.has(a.kind) || this.hidden.has(b.kind)) return;
      // Only links that meet what is chosen, or that lead from it, are lit. Two lit points may have nothing to do with it.
      const lit = this.lit !== null && this.lit.has(a.id) && this.lit.has(b.id) && (kind !== 'near' || a.id === this.chosen || b.id === this.chosen);
      if (kind === 'near' && !lit && this.lit) return;
      const color = COLORS[(b.kind === 'measure' ? b : a.kind === 'provider' ? b : b.kind === 'station' ? b : a).measures?.[0] ?? ''] ?? PLAIN;
      const bend = kind === 'near' || kind === 'station' ? 0 : 0.12;
      const [mx, my] = [(a.x + b.x) / 2 - (b.y - a.y) * bend, (a.y + b.y) / 2 + (b.x - a.x) * bend];
      pen.beginPath();
      pen.moveTo(a.x, a.y);
      pen.quadraticCurveTo(mx, my, b.x, b.y);
      pen.strokeStyle = color;
      pen.globalAlpha = lit ? 0.85 : this.lit ? 0.05 : kind === 'near' ? quiet : kind === 'station' ? 0.3 - this.coast * 0.18 : 0.38;
      pen.lineWidth = (lit ? 1.8 : 1) * thin;
      pen.setLineDash(kind === 'near' ? [3 * thin, 3 * thin] : []);
      pen.stroke();
      if (lit && !this.still && kind !== 'near') {
        const t = (now / 1800 + i * 0.37) % 1;
        const u = 1 - t;
        pulses.push([u * u * a.x + 2 * u * t * mx + t * t * b.x, u * u * a.y + 2 * u * t * my + t * t * b.y, color]);
      }
    });
    pen.setLineDash([]);
    pen.globalAlpha = 1;
    for (const [x, y, color] of pulses) {
      const size = 14 * thin;
      pen.drawImage(this.glowOf(color), x - size / 2, y - size / 2, size, size);
      pen.fillStyle = '#fff';
      pen.beginPath();
      pen.arc(x, y, 1.6 * thin, 0, Math.PI * 2);
      pen.fill();
    }
  }

  private glowOf(color: string) {
    let made = this.glow.get(color);
    if (!made) {
      made = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
      const pen = made.getContext('2d')!;
      const fade = pen.createRadialGradient(32, 32, 0, 32, 32, 32);
      fade.addColorStop(0, `${color}cc`);
      fade.addColorStop(0.4, `${color}44`);
      fade.addColorStop(1, `${color}00`);
      pen.fillStyle = fade;
      pen.fillRect(0, 0, 64, 64);
      this.glow.set(color, made);
    }
    return made;
  }

  private paintPoint(pen: CanvasRenderingContext2D, point: Point) {
    const { x, y, r, kind } = point;
    const colors = point.measures?.length ? point.measures.map((name) => COLORS[name] ?? PLAIN) : [kind === 'site' || kind === 'dashboard' ? USES : PLAIN];
    const bright = this.bright(point);
    pen.globalAlpha = bright ? 1 : 0.14;
    if (bright && kind !== 'provider') {
      const size = r * (kind === 'station' ? 4.2 : 3.4);
      pen.drawImage(this.glowOf(colors[0]!), x - size, y - size, size * 2, size * 2);
    }
    const slices = (outer: number) => colors.forEach((color, i) => {
      pen.beginPath();
      if (colors.length > 1) pen.moveTo(x, y);
      pen.arc(x, y, outer, (i / colors.length) * Math.PI * 2 - Math.PI / 2, ((i + 1) / colors.length) * Math.PI * 2 - Math.PI / 2);
      pen.fillStyle = color;
      pen.fill();
    });
    const block = (size: number, turn: number) => {
      pen.beginPath();
      if (turn) { pen.moveTo(x, y - size); pen.lineTo(x + size, y); pen.lineTo(x, y + size); pen.lineTo(x - size, y); pen.closePath(); }
      else pen.roundRect(x - size, y - size * 0.8, size * 2, size * 1.6, size * 0.3);
    };
    if (kind === 'station') slices(r);
    else if (kind === 'source') {
      slices(r);
      pen.beginPath();
      pen.arc(x, y, r * 0.66, 0, Math.PI * 2);
      pen.fillStyle = '#082038';
      pen.fill();
      slices(r * 0.34);
    } else if (kind === 'measure') { block(r, 1); pen.fillStyle = colors[0]!; pen.fill(); }
    else if (kind === 'provider') { block(r, 0); pen.fillStyle = '#082038'; pen.fill(); pen.strokeStyle = INK; pen.lineWidth = 1.8; pen.stroke(); }
    else { block(r, 0); pen.fillStyle = USES; pen.fill(); }
    if (point === this.hovered || point.id === this.chosen) {
      pen.beginPath();
      pen.arc(x, y, r + 5 / this.at.k, 0, Math.PI * 2);
      pen.strokeStyle = '#fff';
      pen.lineWidth = 2 / this.at.k;
      pen.stroke();
    }
    pen.globalAlpha = 1;
  }

  /** Names are written at one size however far the picture is zoomed, the most important first, and never over each other. */
  private paintNames(pen: CanvasRenderingContext2D) {
    const rank = (p: Point) => (p === this.hovered || p.id === this.chosen ? 0 : { measure: 1, source: 2, site: 2, dashboard: 3, provider: 4, station: 5 }[p.kind]);
    const taken: [number, number, number, number, Point?][] = [];
    for (const p of this.points) {
      if (p.kind === 'station' || this.hidden.has(p.kind) || !this.bright(p)) continue;
      const [x, y, size] = [this.at.applyX(p.x), this.at.applyY(p.y), p.r * this.at.k * 0.8];
      taken.push([x - size, y - size, x + size, y + size, p]);
    }
    const small = this.width < 600;
    pen.textAlign = 'left';
    pen.textBaseline = 'top';
    pen.lineJoin = 'round';
    for (const point of this.points.filter((p) => !this.hidden.has(p.kind)).sort((a, b) => rank(a) - rank(b) || b.r - a.r)) {
      const first = rank(point) === 0;
      if (!first && !this.bright(point)) continue;
      if (point.kind === 'station' && !first && this.at.k < 1.5 && !(this.lit && this.lit.size < 60)) continue;
      const hub = point.kind === 'source' || point.kind === 'measure' || point.kind === 'site';
      pen.font = `${hub || first ? 600 : 500} ${hub ? (small ? 12 : 13.5) : small ? 11 : 12}px "Open Sans Variable", "Open Sans", sans-serif`;
      const name = first ? shortName(point, 60) : shortName(point, small ? 22 : 34);
      const wide = pen.measureText(name).width;
      const [px, py, off] = [this.at.applyX(point.x), this.at.applyY(point.y), point.r * this.at.k + 5];
      if (px < -20 || px > this.width + 20 || py < -20 || py > this.height) continue;
      // Under the point, or wherever around it there is room. In the coast's column of sources, beside it.
      const [under, over, right, left] = [[px - wide / 2, py + off], [px - wide / 2, py - off - 16], [px + off + 2, py - 8], [px - off - 2 - wide, py - 8]] as const;
      const column = this.coast > 0.5 && !small;
      const places = column && point.kind === 'source' ? [right, left] : column && point.kind === 'provider' ? [under, over] : [under, over, right, left];
      const boxes = places.map(([left, y]) => {
        const x = Math.min(Math.max(left, 6), this.width - wide - 6);
        return [x - 3, y - 1, x + wide + 3, y + 17] as [number, number, number, number];
      });
      const box = boxes.find((b) => !taken.some((t) => t[4] !== point && t[0] < b[2] && t[2] > b[0] && t[1] < b[3] && t[3] > b[1])) ?? (first ? boxes[0] : undefined);
      if (!box) continue;
      taken.push(box);
      const [x, y] = [box[0] + 3, box[1] + 1];
      pen.strokeStyle = 'rgb(6 24 42 / 0.85)';
      pen.lineWidth = 4;
      pen.strokeText(name, x, y);
      pen.fillStyle = hub || first ? INK : '#c3d7e3';
      pen.fillText(name, x, y);
    }
  }
}

/** A provider's own words run long: "NOAA National Data Buoy Center and CDIP, through NOAA CoastWatch". */
export function shortName(node: { kind: string; name: string }, most = 60) {
  const name = node.kind === 'provider' ? node.name.split(/, | \(/)[0]! : node.name;
  return name.length > most ? `${name.slice(0, most - 1).trimEnd()}…` : name;
}
