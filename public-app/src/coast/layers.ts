// The map layers the API serves: /public/maps lists them, /public/maps/{layer}/{date} is one day.
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@nanoos/shared';
import type { Units } from '../units';
import type { Field } from './scene';

export interface MapLayer { id: string; title: string; unit: string; source: string; baseline?: string; newestDataAt: string; dates: string[] }

/** Whatever layers there are. None is not an error: the coast is complete without them. */
export function useMapLayers(): MapLayer[] {
  const [layers, set] = useState<MapLayer[]>([]);
  useEffect(() => {
    let here = true;
    api.get<{ layers: MapLayer[] }>('/public/maps').then((r) => here && set(r.layers.filter((l) => l.dates.length)), () => {});
    return () => { here = false; };
  }, []);
  return layers;
}

/** The newest day of a layer up to a moment, or its first day when the moment is earlier than all of them. */
export const dateFor = (layer: MapLayer, time: number) => {
  const wanted = new Date(time).toISOString().slice(0, 10);
  return layer.dates.filter((d) => d <= wanted).at(-1) ?? layer.dates[0]!;
};

/** One day of one layer. The last day stays up while the next one loads, so the time slider does not flicker. */
export function useField(layer: MapLayer | undefined, date: string | undefined) {
  const cache = useRef(new Map<string, Promise<Field>>());
  const [shown, set] = useState<{ layer: string; date: string; field: Field } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!layer || !date) return;
    const key = `/public/maps/${layer.id}/${date}`;
    let current = true;
    // A short wait, so dragging across a month does not ask for every day passed on the way.
    const timer = setTimeout(() => {
      const answer = cache.current.get(key) ?? api.get<Field>(key);
      cache.current.set(key, answer);
      answer.then(
        (field) => { if (current) { set({ layer: layer.id, date, field }); setFailed(false); } },
        () => { cache.current.delete(key); if (current) setFailed(true); },
      );
    }, cache.current.has(key) ? 0 : 120);
    return () => { current = false; clearTimeout(timer); };
  }, [layer, date]);
  return useMemo(() => (layer && shown?.layer === layer.id ? { ...shown, failed } : { layer: '', date: '', field: null, failed: !!layer && failed }), [layer, shown, failed]);
}

/** Where the color scale ends. Fixed for each kind of layer, so one day can be compared with another. */
export const limitOf = (layer: MapLayer) => (layer.unit === 'degC' ? 4 : layer.unit === 'm' ? 0.3 : 1);

export function formatValue(value: number, unit: string, units: Units): string {
  if (unit === 'm') return units.formatDifference(value);
  if (unit === 'degC') return `${value > 0 ? '+' : value < 0 ? '−' : ''}${units.formatWarming(value)}`;
  return `${value} ${unit}`;
}

export function valueAt(field: Field, lon: number, lat: number): number | null {
  const [column, row] = [Math.round((lon - field.west) / field.step), Math.round((field.north - lat) / field.step)];
  return column < 0 || row < 0 || column >= field.width || row >= field.height ? null : field.values[row * field.width + column] ?? null;
}
