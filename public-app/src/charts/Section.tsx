import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { Crossing } from '../analysis';
import { temperatureColor } from '../colors';
import { stretch, unstretch } from '../coast/geo';
import { hour, useUnits } from '../units';
import { useWidth } from './useWidth';

interface Props { crossing: Crossing; step: number; deepest: number; /** km offshore at the left edge */ reach: number; name: string }
const M = { top: 6, right: 8, bottom: 42, left: 62 };

/** One crossing as a slice through the ocean: the shore on the right, as on a map of this coast. */
export function Section({ crossing, step, deepest, reach, name }: Props) {
  const units = useUnits();
  const [ref, width] = useWidth<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const height = Math.min(Math.max(width * 0.5, 230), 320);
  const [w, h] = [Math.max(width - M.left - M.right, 0), height - M.top - M.bottom];
  const columns = [...crossing.columns].sort((a, b) => b.offshore - a.offshore);
  const y = (metres: number) => M.top + (stretch(metres) / stretch(deepest)) * h;
  const x = (km: number) => M.left + (1 - km / reach) * w;
  const depthAt = (py: number) => Math.max(unstretch(((py - M.top) / h) * stretch(deepest)), 0);

  useEffect(() => {
    const pen = canvas.current?.getContext('2d');
    if (!pen || !w) return;
    const ratio = Math.min(devicePixelRatio, 2);
    canvas.current!.width = w * ratio;
    canvas.current!.height = h * ratio;
    pen.setTransform(ratio, 0, 0, ratio, -M.left * ratio, -M.top * ratio);
    columns.forEach((column, i) => {
      // Each 12 hours of dives reaches halfway to its neighbours, but never fills a real gap.
      const px = x(column.offshore);
      const [before, after] = [columns[i - 1], columns[i + 1]];
      const half = (other: typeof before) => Math.min(Math.abs(x(other?.offshore ?? column.offshore + 8) - px) / 2, (15 / reach) * w);
      const [l, r] = [px - half(before), px + half(after)];
      column.temperature.forEach((value, d) => {
        if (value === null) return;
        pen.fillStyle = `rgb(${temperatureColor(value).map(Math.round).join(' ')})`;
        const top = y(d * step);
        pen.fillRect(l, top, r - l + 0.6, y((d + 1) * step) - top + 0.6);
      });
    });
  }, [crossing, w, h, reach, deepest]);

  const move = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const [px, py] = [e.clientX - box.left, e.clientY - box.top];
    setAt(px >= M.left && px <= width - M.right && py >= M.top && py <= height - M.bottom ? { x: px, y: py } : null);
  };
  const km = at ? (1 - (at.x - M.left) / w) * reach : 0;
  const near = at && columns.reduce((a, b) => (Math.abs(b.offshore - km) < Math.abs(a.offshore - km) ? b : a));
  const metres = at ? depthAt(at.y) : 0;
  const value = near && Math.abs(near.offshore - km) < 15 ? near.temperature[Math.floor(metres / step)] ?? null : null;

  const stepKm = units.distanceStep * (reach > 120 ? 50 : 10);
  return (
    <div className="chart section" ref={ref}>
      {width > 0 && (
        <>
          <canvas ref={canvas} style={{ left: M.left, top: M.top, width: w, height: h }} aria-hidden="true" />
          <svg width={width} height={height} role="img" aria-label={`${name}: water temperature by depth and distance from the coast`} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)}>
            {[0, ...units.depthTicks].filter((d, i, all) => d <= deepest && (!d || y(d) - y(0) > 26) && (i < 2 || y(d) - y(all[i - 1]!) > 13)).map((d) => (
              <g key={d}><path className="section-grid" d={`M${M.left} ${y(d)}H${width - M.right}`} /><text x={M.left - 8} y={y(d)} dy={d ? '0.32em' : '0.7em'} textAnchor="end">{d ? units.formatDepth(d) : 'Surface'}</text></g>
            ))}
            {Array.from({ length: Math.floor(reach / stepKm) + 1 }, (_, i) => i * stepKm).map((d) => (
              <text key={d} x={x(d)} y={height - 24} textAnchor={d ? 'middle' : 'end'}>{d ? units.formatDistance(d) : 'Coast'}</text>
            ))}
            <text x={M.left + w / 2} y={height - 5} textAnchor="middle">Distance from the coast</text>
            {at && <circle cx={at.x} cy={at.y} r="6" className="section-aim" />}
          </svg>
        </>
      )}
      {at && near && (
        <div className="tip" style={at.x > width / 2 ? { right: width - at.x + 14 } : { left: at.x + 14 }}>
          <span>{units.formatDepth(metres)} down, {units.formatDistance(km)} out</span>
          <p><b>{value === null ? 'Not measured' : units.formatTemperature(value)}</b></p>
          {value !== null && <span>{hour(near.at)}</span>}
        </div>
      )}
    </div>
  );
}
