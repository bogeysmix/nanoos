// The map layers the API serves: /public/maps lists them, /public/maps/{layer}/{date} is one day.
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, type MapField, type MapLayer, type MapLayerList } from '@nanoos/shared';
import { differenceColor, PLANKTON, planktonColor, toxicColor, WAVES, waveColor } from '../colors';
import type { Units } from '../units';
import type { Box } from './areas';

/** The layers there are, of those named below: a new kind waits until the page knows how to show it. None is not an error: the coast is complete without them. */
export function useMapLayers(): MapLayer[] {
  const [layers, set] = useState<MapLayer[]>([]);
  useEffect(() => {
    let here = true;
    api.get<MapLayerList>('/public/maps').then((r) => here && set(r.layers.filter((l) => l.dates.length && NAMES[l.id])), () => {});
    return () => { here = false; };
  }, []);
  return layers;
}

/** Plain names for the layers we know. */
const NAMES: Record<string, string> = { 'sst-anomaly': 'Temperature, against normal', 'ssh-anomaly': 'Height, against normal', 'sst-anomaly-monthly': 'Temperature, by month', 'chlorophyll-anomaly-monthly': 'Plankton, by month', 'toxic-algae': 'Toxic algae, model estimate', 'wave-height-forecast': 'Wave height, forecast' };
const NOTES: Record<string, string> = { 'wave-height-forecast': 'It shows the highest waves of each day, and is much less certain after a week.', 'ssh-anomaly': 'It includes the usual rise and fall with the seasons.',
  'chlorophyll-anomaly-monthly': 'Satellites read it from the color of the water. It is experimental, and least certain in cloudy winter months.',
  'toxic-algae': 'It is the chance that algae hold the toxin domoic acid. It is experimental, and never a sign that shellfish are safe to eat.' };
export const noteOn = (layer: MapLayer) => NOTES[layer.id] ?? '';
export const nameOf = (layer: MapLayer) => NAMES[layer.id] ?? layer.title;

/** The newest day of a layer up to a moment. undefined: it has none within ten days, and one from another season would mislead. */
export const dateFor = (layer: MapLayer, time: number) => {
  const wanted = new Date(time).toISOString().slice(0, 10);
  const found = layer.dates.findLast((d) => d <= wanted) ?? layer.dates[0]!;
  return Math.abs(Date.parse(found) - Date.parse(wanted)) <= 10 * 86_400_000 ? found : undefined;
};

/** Layers that don't follow the page's period, but have a slider of their own: a forecast, or one map a month. */
export const ownTime = (layer: MapLayer) => layer.every === 'month' || !!layer.issuedAt;
/** Where that slider starts: at today's forecast, or the newest month. */
export const opensAt = (layer: MapLayer, now: number) =>
  (layer.issuedAt ? layer.dates.find((d) => d >= new Date(now).toISOString().slice(0, 10)) : undefined) ?? layer.dates.at(-1)!;

/** Only the part around an area is asked for, with some to spare so its edge lies out of the way. */
export const mapPath = (layer: string, date: string, box: Box) =>
  `/public/maps/${layer}/${date}?box=${[box.west - 1, box.south - 1, box.east + 1, box.north + 1].map((n) => Math.round(n * 10) / 10).join(',')}`;

/** One day of one layer. The last day stays up while the next one loads, so the time slider does not flicker. */
export function useField(layer: MapLayer | undefined, date: string | undefined, box: Box) {
  const cache = useRef(new Map<string, Promise<MapField>>());
  const [shown, set] = useState<{ layer: string; date: string; field: MapField } | null>(null);
  const [failed, setFailed] = useState(false);
  // While a long period plays, days are passed faster than they load. Each is shown when it comes, unless a later one already is.
  const asked = useRef({ turn: 0, shown: 0, about: '' });
  useEffect(() => {
    if (!layer || !date) return;
    const key = mapPath(layer.id, date, box);
    const about = mapPath(layer.id, '', box);
    const turn = ++asked.current.turn;
    asked.current.about = about;
    const wanted = () => asked.current.about === about && turn > asked.current.shown;
    // A short wait, so dragging across a month does not ask for every day passed on the way.
    const timer = setTimeout(() => {
      const answer = cache.current.get(key) ?? api.get<MapField>(key);
      cache.current.set(key, answer);
      if (cache.current.size > 150) cache.current.delete(cache.current.keys().next().value!);
      answer.then(
        (field) => { if (wanted()) { asked.current.shown = turn; set({ layer: layer.id, date, field }); setFailed(false); } },
        () => { cache.current.delete(key); if (turn === asked.current.turn) setFailed(true); },
      );
    }, cache.current.has(key) ? 0 : 120);
    return () => clearTimeout(timer);
  }, [layer, date, box]);
  useEffect(() => () => { asked.current.about = ''; }, []);
  return useMemo(() => {
    const none = !!layer && !date;
    return layer && !none && shown?.layer === layer.id ? { ...shown, failed, none } : { layer: '', date: '', field: null, failed: !!layer && failed, none };
  }, [layer, date, shown, failed]);
}

/** Where the color scale ends. Fixed for each kind of layer, so one day can be compared with another. */
export const limitOf = (layer: MapLayer) => (layer.id === 'wave-height-forecast' ? WAVES[1] : layer.unit === 'degC' ? 6 : layer.unit === 'm' ? 0.5 : layer.unit === 'mg/m3' ? PLANKTON : 1);

/** Its values are not differences from normal, so they start at zero. */
export const isPlain = (layer: MapLayer) => !layer.baseline;

/** Its own colors. null: the blue and crimson of any difference. */
export const colorOf = (layer: MapLayer) => (layer.unit === 'mg/m3' ? planktonColor : layer.unit === 'chance' ? toxicColor : isPlain(layer) ? waveColor : null);
export const paintOf = (layer: MapLayer) => colorOf(layer) ?? differenceColor(limitOf(layer));

export function formatValue(value: number, unit: string, units: Units, plain = false): string {
  if (unit === 'chance') return `${Math.round(value * 100)}%`;
  if (unit === 'mg/m3') return `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value)} mg/m³`;
  if (plain) return units.formatWave(value);
  if (unit === 'm') return units.formatDifference(value);
  if (unit === 'degC') return `${value > 0 ? '+' : value < 0 ? '−' : ''}${units.formatWarming(value)}`;
  return `${value} ${unit}`;
}

export function valueAt(field: MapField, lon: number, lat: number): number | null {
  const [column, row] = [Math.round((lon - field.west) / field.step), Math.round((field.north - lat) / field.step)];
  return column < 0 || row < 0 || column >= field.width || row >= field.height ? null : field.values[row * field.width + column] ?? null;
}
