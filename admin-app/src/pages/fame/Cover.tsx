import { useMemo, useState, type ReactNode } from 'react';
import type { Publication } from '@nanoos/shared';

// The covers of the hall of fame: a picture from the article where there is a free one, and otherwise one of eight drawings,
// chosen by the words of the title. The id decides the details, so two papers on one subject look related and not the same.
const W = 320, H = 200;

type Dice = () => number;
type Drawing = (dice: Dice) => { ground: [string, string]; art: ReactNode };

const DRAWINGS: [RegExp, Drawing][] = [
  [/glider|oxygen|hypoxi/i, glider],
  [/buoy|mooring/i, buoy],
  [/marine (life|mammal)|fish|whale|crab|plankton|species/i, school],
  [/neural|deep|learning|data-driven|classif/i, network],
  [/lidar|laser|dataset|forcing/i, scan],
  [/infrared|thermal|foam|temperature/i, heat],
  [/wave|surf|break|beach|swell/i, curl],
];

export function Cover({ item }: { item: Publication }) {
  const [broken, setBroken] = useState(false);
  if (item.picture && !broken) {
    // The publisher's own copy, asked for without saying who asks.
    return <img src={item.picture} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
  }
  return <Drawn id={item.publicationId} title={item.title} />;
}

export function Drawn({ id, title }: { id: string; title: string }) {
  const { ground, art } = useMemo(() => {
    const draw = DRAWINGS.find(([words]) => words.test(title))?.[1] ?? currents;
    return draw(diceFor(id));
  }, [id, title]);
  const name = `ground-${id.replace(/[^\w-]/g, '')}`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs><linearGradient id={name} x2="0" y2="1"><stop stopColor={ground[0]} /><stop offset="1" stopColor={ground[1]} /></linearGradient></defs>
      <rect width={W} height={H} fill={`url(#${name})`} />
      {art}
    </svg>
  );
}

/** The same numbers every time for one id. */
function diceFor(id: string): Dice {
  let seed = [...id].reduce((sum, letter) => Math.imul(sum ^ letter.charCodeAt(0), 16777619), 2166136261);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const line = (points: number[][]) => `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}`;
const mix = (from: number[], to: number[], t: number) => `rgb(${from.map((c, i) => Math.round(c + (to[i] - c) * t)).join(' ')})`;

const pick = <T,>(dice: Dice, options: T[]) => options[Math.floor(dice() * options.length)];
/** Half of the drawings face the other way. */
const facing = (dice: Dice) => (dice() > 0.5 ? undefined : `translate(${W}) scale(-1 1)`);

const WATER: { ground: [string, string]; from: number[]; to: number[] }[] = [
  { ground: ['#071b31', '#0c4a6b'], from: [22, 120, 168], to: [236, 250, 255] },
  { ground: ['#1b0f3d', '#5b2a6e'], from: [140, 70, 170], to: [255, 222, 170] },
  { ground: ['#04262b', '#0d5f5a'], from: [20, 140, 130], to: [226, 255, 214] },
  { ground: ['#3a1230', '#b5533c'], from: [214, 96, 90], to: [255, 240, 200] },
];

/** A breaking wave: lines that climb its back, go over the lip and roll up inside. */
function curl(dice: Dice) {
  const { ground, from, to } = pick(dice, WATER), way = facing(dice);
  const cx = 190 + dice() * 30, cy = 92 + dice() * 10, turn = 1.25 + dice() * 0.3;
  const art = range(26).map((i) => {
    const r = 9 + i * 4.1, points: number[][] = [];
    for (let t = 0; t <= 1; t += 0.05) { // the long back of the wave
      const ease = t * t * (3 - 2 * t);
      points.push([-10 + (cx + 10) * t, 196 - i * 1.6 + (cy - r - 196 + i * 1.6) * ease ** 1.35]);
    }
    for (let a = 0; a <= Math.PI * turn; a += 0.05) { // over, and in
      const shrink = r * (1 - 0.13 * a);
      points.push([cx + Math.sin(a) * shrink * 1.12, cy - Math.cos(a) * shrink]);
    }
    return <path key={i} d={line(points)} fill="none" stroke={mix(from, to, i / 25)} strokeWidth={0.7 + i * 0.045} strokeLinecap="round" />;
  });
  const spray = range(46).map((i) => (
    <circle key={i} cx={cx + 40 + (dice() - 0.35) * 110} cy={cy - 74 + dice() ** 1.5 * 120} r={0.5 + dice() * 1.5} fill={mix(from, to, 1)} opacity={0.25 + dice() * 0.6} />
  ));
  return { ground, art: <g transform={way}>{art}{spray}</g> };
}

/** A laser's view: one scan line behind another, and a crest that steepens as it comes closer. */
function scan(dice: Dice) {
  const from = 70 + dice() * 60, drift = 4 + dice() * 2, way = facing(dice), warm = dice() > 0.5;
  const far = warm ? [120, 84, 190] : [30, 110, 150], near = warm ? [255, 214, 140] : [190, 255, 236];
  const art = range(24).map((row) => {
    const t = row / 23, base = 58 + row * 6.4, crest = from + row * drift, points: number[][] = [];
    for (let x = -4; x <= W + 4; x += 4) {
      const gap = x - crest, wide = gap < 0 ? 34 : 34 - 22 * t; // the front gets steeper
      points.push([x, base - (10 + 44 * t) * Math.exp(-((gap / wide) ** 2)) - 3 * Math.sin(x / 17 + row * 0.7) - dice() * 2.2]);
    }
    return <path key={row} d={`${line(points)}V${H + 9}H-4Z`} fill="#0b1026" stroke={mix(far, near, t)} strokeWidth={0.6 + t * 0.8} />;
  });
  return { ground: ['#0b1026', '#0b1026'] as [string, string], art: <g transform={way}>{art}</g> };
}

const HEAT = [[20, 11, 52], [74, 15, 109], [128, 31, 108], [181, 54, 85], [226, 86, 52], [249, 142, 9], [250, 194, 40], [252, 255, 190]];

/** A heat-sensing camera over the surf: cold water behind, and warm foam along the front. */
function heat(dice: Dice) {
  const a = dice() * 6, b = dice() * 6, tilt = (dice() - 0.5) * 110, way = facing(dice);
  const edge = (y: number, i: number) => 40 + i * 25 + ((y - 100) / 100) * tilt + 13 * Math.sin(y / 23 + a + i * 0.35) + 7 * Math.sin(y / 9 + b + i * 0.8);
  const bands = HEAT.slice(1).map((color, i) => (
    <path key={i} d={`${line(range(41).map((n) => [edge(n * 5, i), n * 5]))}H${W}V0Z`} fill={`rgb(${color.join(' ')})`} />
  ));
  const behind = <path d={`${line(range(41).map((n) => [edge(n * 5, 7.6), n * 5]))}H${W}V0Z`} fill="rgb(74 15 109)" />;
  const streaks = range(34).map((i) => {
    const y = dice() * H, x = edge(y, 7.8) + dice() * 70, long = 8 + dice() * 34;
    return <path key={i} d={`M${x} ${y}q${long / 2} ${dice() * 8 - 4} ${long} 0`} fill="none" stroke={`rgb(${HEAT[3 + Math.floor(dice() * 4)].join(' ')})`} strokeWidth={0.8 + dice() * 2} strokeLinecap="round" opacity="0.75" />;
  });
  return { ground: ['#140b34', '#140b34'] as [string, string], art: <g transform={way}>{bands}{behind}{streaks}</g> };
}

/** A yellow buoy riding layers of swell, on its line to the bottom. */
function buoy(dice: Dice) {
  const x = 120 + dice() * 90, phase = dice() * 6, dusk = dice() > 0.5;
  const sea = (at: number, i: number) => 104 + i * 15 + (9 - i * 0.7) * Math.sin(at / (34 + i * 3) + phase + i * 0.9);
  const sky: [string, string] = dusk ? ['#2b1a55', '#e0876a'] : ['#0f3a5c', '#8fd0d8'];
  const layer = (i: number) => (
    <path key={i} d={`${line(range(41).map((n) => [n * 8, sea(n * 8, i)]))}V${H}H0Z`} fill={mix(dusk ? [92, 62, 128] : [40, 132, 160], [6, 26, 48], (i + 1) / 7)} />
  );
  const y = sea(x, 1), lean = Math.cos(x / 37 + phase + 0.9) * 14;
  return { ground: sky, art: (
    <>
      <circle cx={x > 165 ? 78 : 246} cy="62" r="25" fill="#fff3d6" opacity="0.9" />
      {layer(0)}{layer(1)}
      <g transform={`translate(${x} ${y - 2}) rotate(${lean})`}>
        <path d="M0-21v-13M-5-34h10" stroke="#16283a" strokeWidth="2" />
        <circle r="21" fill="#ffc72c" /><path d="M-21 0a21 21 0 0 0 42 0Z" fill="#d99a05" /><path d="M-21-2.5h42v5h-42Z" fill="#16283a" />
        <path d="M-12-11a15 15 0 0 1 9-6" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" fill="none" opacity="0.8" />
      </g>
      <g opacity="0.94">{range(5).map((i) => layer(i + 2))}</g>
      <path d={`M${x} ${sea(x, 2) + 2}q14 30 4 ${H - sea(x, 2)}`} stroke="#fff" strokeWidth="1" strokeDasharray="1 4" strokeLinecap="round" fill="none" opacity="0.6" />
    </>
  ) };
}

/** A glider's path through the layers of the sea, colored by how much oxygen there is. */
function glider(dice: Dice) {
  const step = 34 + dice() * 8, floor = (x: number) => 112 + (1 - x / W) * 74 + 5 * Math.sin(x / 19 + dice() * 0.2);
  const bottom = range(41).map((n) => [n * 8, floor(n * 8)]);
  const marks: ReactNode[] = [];
  let x = 14, y = 34, down = true;
  while (x < 292) {
    marks.push(<circle key={marks.length} cx={x} cy={y} r="2.1" fill={mix([140, 255, 220], [226, 60, 140], Math.min(1, Math.max(0, (y - 40) / 105)))} />);
    x += step / 22;
    y += down ? 6 : -6;
    if (down && y > bottom[Math.min(40, Math.round(x / 8))][1] - 10) down = false;
    if (!down && y < 34) down = true;
  }
  const layers = range(6).map((i) => (
    <path key={i} d={`${line(range(41).map((n) => [n * 8, 22 + i * 27 + 4 * Math.sin(n / 4 + i)]))}V${H}H0Z`} fill={mix([22, 126, 158], [8, 20, 48], i / 5)} />
  ));
  return { ground: ['#bfe6ea', '#8fd0d8'] as [string, string], art: (
    <>
      {layers}{marks}
      <path d={`${line(bottom)}V${H}H0Z`} fill="#050d1f" /><path d={line(bottom)} stroke="#3f6f86" fill="none" />
      <g transform={`translate(${x} ${y}) rotate(${down ? 28 : -28})`}>
        <path d="M-2 1l-9 13h5l10-12Z" fill="#d99a05" /><path d="M-17 0q3-5 10-5h16q8 0 11 5q-3 5-11 5h-16q-7 0-10-5Z" fill="#ffc72c" /><path d="M-15 0l-8-8v16Z" fill="#d99a05" />
      </g>
    </>
  ) };
}

/** A wave on the left becomes the layers of a network, and one number comes out. */
function network(dice: Dice) {
  const columns = [9, 7, 5, 3, 1].map((count, c) => range(count).map((i) => ({
    x: 104 + c * 45, y: 100 + (i - (count - 1) / 2) * 18 + (c < 4 ? 7 * Math.sin(i * 0.9 + c * 1.3) : 0), lit: c === 4 || dice() > 0.45,
  })));
  const wires = columns.slice(0, -1).flatMap((column, c) => column.flatMap((a, i) => columns[c + 1].map((b, j) => {
    const lit = a.lit && b.lit;
    return <path key={`${c}-${i}-${j}`} d={`M${a.x} ${a.y}C${a.x + 22} ${a.y} ${b.x - 22} ${b.y} ${b.x} ${b.y}`} fill="none" stroke={lit ? '#7ff0dc' : '#5a6fae'} strokeWidth={lit ? 0.8 : 0.4} opacity={lit ? 0.6 : 0.4} />;
  })));
  const phase = dice() * 5;
  const swell = range(9).map((i) => (
    <path key={i} d={line(range(23).map((n) => [n * 4.7 - 2, columns[0][i].y + (1 - n / 22) * 13 * Math.sin(n / 3 + i * 0.6 + phase)]))} fill="none" stroke={mix([70, 130, 220], [127, 240, 220], i / 8)} strokeWidth="1.3" />
  ));
  const nodes = columns.flat().map((n, i) => <circle key={i} cx={n.x} cy={n.y} r={n.x > 280 ? 9 : 3.6} fill={n.lit ? '#d8fff6' : '#33427a'} stroke="#7ff0dc" strokeWidth="0.8" />);
  return { ground: ['#10153a', '#241a5c'] as [string, string], art: <>{swell}{wires}{nodes}<circle cx={284} cy={100} r="15" fill="none" stroke="#7ff0dc" opacity="0.5" /></> };
}

/** A school of fish that turns together. */
function school(dice: Dice) {
  const cx = 150 + dice() * 30, cy = 100, way = dice() > 0.5 ? 1 : -1;
  const fish = range(230).map((i) => {
    const angle = dice() * Math.PI * 2, far = 26 + Math.sqrt(dice()) * 122, size = 0.55 + dice() * 0.75;
    const x = cx + Math.cos(angle) * far * 1.25, y = cy + Math.sin(angle) * far * 0.72;
    const heading = (Math.atan2(Math.cos(angle) * 0.72, -Math.sin(angle) * 1.25) * 180) / Math.PI + (way < 0 ? 180 : 0) + (dice() - 0.5) * 22;
    return <path key={i} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${heading.toFixed(0)}) scale(${size.toFixed(2)})`} d="M7 0Q1-3.6-5-.4L-9-3v6L-5 .4Q1 3.6 7 0Z" fill={mix([38, 140, 160], [240, 252, 235], Math.min(1, Math.max(0, 0.5 + (cy - y) / 150 + (dice() - 0.5) * 0.5)))} />;
  });
  const rays = range(5).map((i) => <path key={i} d={`M${40 + i * 55} -5l${-30 + i * 6} 215h${26 + i * 5}l${14 - i * 5}-215Z`} fill="#bff4ee" opacity="0.07" />);
  return { ground: ['#0f7f8f', '#04203a'] as [string, string], art: <>{rays}{fish}</> };
}

/** Lines that follow the water around a few eddies. */
function currents(dice: Dice) {
  const eddies = range(5).map((i) => ({ x: 30 + i * 65 + dice() * 25, y: 35 + dice() * 130, pull: (i % 2 ? 1 : -1) * (18 + dice() * 20) }));
  const lines = range(170).map((i) => {
    let x = dice() * W, y = dice() * H;
    const points = [[x, y]];
    for (let n = 0; n < 26; n += 1) {
      let u = 1.1, v = 0.15;
      for (const eddy of eddies) {
        const dx = x - eddy.x, dy = y - eddy.y, near = dx * dx + dy * dy + 260;
        u -= (eddy.pull * dy) / near;
        v += (eddy.pull * dx) / near;
      }
      const speed = Math.hypot(u, v) || 1;
      x += (u / speed) * 2.6;
      y += (v / speed) * 2.6;
      points.push([x, y]);
    }
    return <path key={i} d={line(points)} fill="none" stroke={mix([32, 120, 180], [250, 226, 150], dice() ** 1.6)} strokeWidth={0.6 + dice() * 1.1} strokeLinecap="round" opacity={0.45 + dice() * 0.5} />;
  });
  return { ground: ['#06223c', '#0a3b52'] as [string, string], art: lines };
}
