// Flint (github.com/microsoft/flint-chart, MIT) and the chart engine under it, for the forms the kit does not draw.
// It is a second script because it is bigger than the rest of the frame put together: kit.tsx asks for it the first
// time a dashboard uses <Flint>.
import { useState } from 'react';
import { FlintChart, type FlintChartProps } from 'flint-chart/react/vegalite';

export interface FlintWish {
  data: Record<string, unknown>[];
  chart: string;
  encodings: Record<string, unknown>;
  types?: Record<string, unknown>;
  names?: Record<string, string>;
  properties?: Record<string, unknown>;
  interactions?: string[];
  width: number;
  height: number;
  colors: Record<'above' | 'below' | 'ink' | 'soft' | 'line' | 'axis' | 'rest' | 'panel', string> & { series: string[] };
  ramps: Record<string, string[]>;
}
type Spec = FlintChartProps['spec'];

// Flint writes times in the reader's own time zone, and has no setting for it. All of ours are UTC and say so. Without
// its zone, a time is read as local and written back as it stood: 14:00 UTC stays 14:00 wherever the reader is.
const TIME = /^(\d{4}-\d\d-\d\d)(?:[T ](\d\d:\d\d(?::\d\d(?:\.\d+)?)?)(?:Z|\+00:00)?)?$/;
const asWritten = (value: unknown) => {
  if (value instanceof Date) value = value.toISOString();
  const time = typeof value === 'string' && TIME.exec(value);
  return time ? `${time[1]}T${time[2] ?? '00:00:00'}` : value;
};

// Flint takes the unit "m" for millions and prints a water level of 0.4 m as 400k. So it is never told a unit: the unit
// goes into the name of the field, as text.
function named({ types = {}, names = {} }: FlintWish) {
  const plain: Record<string, unknown> = {};
  const shown = { ...names };
  for (const [field, type] of Object.entries(types)) {
    if (typeof type !== 'object' || !type || !('unit' in type)) {
      plain[field] = type;
      continue;
    }
    const { unit, ...rest } = type;
    plain[field] = rest;
    const name = names[field] ?? field;
    shown[field] = unit && !name.endsWith(`(${unit})`) ? `${name} (${unit})` : name;
  }
  return { semantic_types: plain, field_display_names: shown };
}

function theme({ colors, ramps }: FlintWish): Spec['theme_spec'] {
  const body = { family: "'Open Sans Variable', sans-serif", color: colors.soft, size: 12 };
  return {
    id: 'kit',
    ink: {
      surface: { source: 'host' },
      text: { primary: colors.ink, secondary: colors.soft, muted: colors.soft, inverse: colors.panel },
      structure: { axis: colors.axis, grid: colors.line, rule: colors.axis, zero: colors.rest },
      series: {
        single: colors.series[0],
        categorical: colors.series,
        sequential: { stops: ramps.sequential, consumption: 'interpolate' },
        diverging: { stops: ramps.diverging, neutral: ramps.diverging[3], consumption: 'interpolate' },
        overflow: colors.rest,
        status: { positive: colors.above, negative: colors.below, neutral: colors.rest },
      },
      accent: colors.above,
    },
    type: { minSize: 11, axisLabel: body, axisTitle: body, valueLabel: { ...body, color: colors.ink }, keyLabel: { ...body, color: colors.ink }, keyTitle: body },
  } as Spec['theme_spec'];
}

const fieldOf = (channel: unknown) => (typeof channel === 'string' ? channel : (channel as { field?: string } | undefined)?.field);

/** Flint's own words for these say little. The model reads the message and mends its code by it. */
function check({ data, chart, encodings }: FlintWish) {
  if (chart === 'Map' || chart === 'Choropleth') throw new Error(`Flint: '${chart}' is not available here. Use CoastMap.`);
  if (!encodings || typeof encodings !== 'object') throw new Error("Flint: `encodings` is missing, such as { x: 'month', y: 'temperature' }.");
  const columns = new Set(data.flatMap((row) => Object.keys(row)));
  for (const [channel, given] of Object.entries(encodings)) {
    for (const one of [given].flat()) {
      const field = fieldOf(one ?? undefined);
      if (field && !columns.has(field)) throw new Error(`Flint: ${channel} asks for the column '${field}'. The rows have ${[...columns].join(', ')}.`);
    }
  }
}

/** Names that stand on an axis get no colors as well: they would say nothing new, and after eight they would repeat. */
function uncolored({ data, encodings }: FlintWish) {
  const { color, ...rest } = encodings;
  const field = fieldOf(color);
  const twice = field && (field === fieldOf(rest.x) || field === fieldOf(rest.y)) && data.some((row) => typeof row[field] === 'string');
  return twice ? rest : encodings;
}

export function Chart(wish: FlintWish) {
  const [failed, setFailed] = useState<Error>();
  if (failed) throw failed; // to the frame's own catch, so that the model hears of it and can mend it
  check(wish);
  const { data, chart, properties, interactions, height } = wish;
  const width = chart === 'Calendar Heatmap' ? Math.max(wish.width, 680) : wish.width; // a year of weeks scrolls on a phone
  const size = { width, height };
  const spec = {
    data: { values: data.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, asWritten(value)]))) },
    ...named(wish),
    chart_spec: { chartType: chart, encodings: uncolored(wish), chartProperties: properties, baseSize: size, canvasSize: size },
    theme_spec: theme(wish),
    ...(interactions?.length ? { interaction_spec: { interactions: interactions.map((type) => ({ type })) } } : {}),
  } as unknown as Spec;
  return (
    <FlintChart
      spec={spec} background={wish.colors.panel} width={width} fit="relayout" ariaLabel={chart} onError={setFailed}
      onWarnings={(warnings) => {
        const wrong = warnings.find((warning) => warning.severity === 'error');
        if (wrong) setFailed(new Error(`Flint: ${wrong.message}`));
      }}
    />
  );
}
