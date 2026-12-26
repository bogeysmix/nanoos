import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { interpolateRgbBasis, quantileSorted, rgb } from 'd3';
import type { MapField } from '@nanoos/shared';

// Below normal is blue, above is crimson, and normal is gray. The same way round as on the public map.
const color = interpolateRgbBasis(['#0b4f7d', '#2c86bb', '#9ccbe4', '#eeeeec', '#eea9ae', '#c8405c', '#7f1c33']);
const steps = Array.from({ length: 256 }, (_, i) => rgb(color(i / 255)));

/** One day of one map layer, a pixel for each cell. */
export function MapPicture({ field }: { field: MapField }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [cell, setCell] = useState<number | null>(null);
  const { width, height, values, step, north, west, unit } = field;
  const sizes = values.filter((v) => v !== null).map(Math.abs).sort((a, b) => a - b);
  const limit = Number((quantileSorted(sizes, 0.98) || 1).toPrecision(2)); // so that one odd cell does not wash out the rest

  useEffect(() => {
    const draw = canvas.current!.getContext('2d')!;
    const image = draw.createImageData(width, height);
    values.forEach((value, i) => {
      if (value === null) return;
      const { r, g, b } = steps[Math.round(Math.min(Math.max((value / limit + 1) / 2, 0), 1) * 255)]!;
      image.data.set([r, g, b, 255], i * 4);
    });
    draw.putImageData(image, 0, 0);
  }, [values, width, height, limit]);

  const point = (e: PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const column = Math.floor(((e.clientX - box.left) / box.width) * width);
    const row = Math.floor(((e.clientY - box.top) / box.height) * height);
    setCell(column >= 0 && column < width && row >= 0 && row < height ? row * width + column : null);
  };
  const middle = north - (height * step) / 2;
  const shape = (width * Math.cos((middle * Math.PI) / 180)) / height; // a degree east is shorter than a degree north
  const value = cell === null ? null : values[cell];
  return (
    <figure className="map-picture">
      <canvas ref={canvas} width={width} height={height} style={{ aspectRatio: shape }} role="img" aria-label={`Map for ${field.date}`}
        onPointerMove={point} onPointerDown={point} onPointerLeave={() => setCell(null)} />
      <figcaption>
        <strong>{field.date}</strong>
        <div className="map-scale" style={{ background: `linear-gradient(to right, ${Array.from({ length: 9 }, (_, i) => color(i / 8)).join(', ')})` }} />
        <div className="map-ends"><span>{-limit} {unit}</span><span>normal</span><span>+{limit} {unit}</span></div>
        <p className="muted">{cell === null ? 'Point at the map to read a cell. Sandy areas are land, or have no data.'
          : `${(north - Math.floor(cell / width) * step).toFixed(2)} N, ${Math.abs(west + (cell % width) * step).toFixed(2)} W: ${value === null ? 'no data' : `${value} ${unit}`}`}</p>
      </figcaption>
    </figure>
  );
}
