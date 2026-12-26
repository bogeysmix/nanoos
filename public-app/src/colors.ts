// The color scales. All of them run dark to light, so they still read in gray and for color-blind visitors.
type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

function scale(low: number, high: number, stops: string[]) {
  const colors = stops.map(rgb);
  return (value: number): Rgb => {
    const at = Math.min(Math.max((value - low) / (high - low), 0), 1) * (colors.length - 1);
    const i = Math.min(Math.floor(at), colors.length - 2);
    return colors[i]!.map((c, k) => c + (colors[i + 1]![k]! - c) * (at - i)) as Rgb;
  };
}
export const css = (color: Rgb) => `rgb(${color.map(Math.round).join(' ')})`;
export const gradient = (color: (value: number) => Rgb, low: number, high: number) =>
  `linear-gradient(to right, ${Array.from({ length: 13 }, (_, i) => css(color(low + ((high - low) * i) / 12))).join(', ')})`;

/** More or less than expected: blue for less, crimson for more, the panel's own navy for no difference. */
export const differenceColor = (limit: number) => scale(-limit, limit, ['#d3f1ff', '#79c8f0', '#2c86bb', '#1d4763', '#b13a57', '#f5707c', '#ffd3cc']);

/** Water level against the prediction, in metres. */
export const LEVEL_LIMIT = 0.9;
export const levelColor = differenceColor(LEVEL_LIMIT);

/** Water temperature, °C: the "thermal" scale oceanographers use (cmocean, Thyng et al. 2016). */
export const TEMPERATURE = [4, 22] as const;
export const temperatureColor = scale(...TEMPERATURE, ['#042333', '#2c3395', '#744992', '#b15f82', '#eb7958', '#fbb43d', '#e8fa5b']);

/** Wind in metres a second. The top of the scale is a storm (Beaufort 10). */
export const WIND = [0, 25] as const;
export const windColor = scale(...WIND, ['#1c4a4a', '#1f7a6a', '#4fb37c', '#a9dd8f', '#f4fbd2']);
/** Air pressure in hPa. Low is the end to notice, so it is the light one. */
export const PRESSURE = [985, 1035] as const;
export const pressureColor = scale(...PRESSURE, ['#fff1d6', '#ecc083', '#bb8347', '#7c532d', '#46301f']);
/** Visibility in kilometres: white for fog. The instruments stop at 10 miles. */
export const VISIBILITY = [0, 16.1] as const;
export const visibilityColor = scale(...VISIBILITY, ['#ffffff', '#c3d0da', '#8199a9', '#3f637c']);

/** Plankton against normal, mg of chlorophyll per cubic metre: purple for less, green for more. The scale is a square
 * root, because the differences near the shore are many times those at sea and both should show. */
export const PLANKTON = 2;
export const PLANKTON_LESS = '#7a4fa8', PLANKTON_MORE = '#1f8a5b';
const planktonScale = scale(-1, 1, ['#ecd9ff', '#b98be0', PLANKTON_LESS, '#1d4763', PLANKTON_MORE, '#63cc7d', '#d8ffc4']);
export const planktonColor = (value: number) => planktonScale(Math.sign(value) * Math.sqrt(Math.min(Math.abs(value) / PLANKTON, 1)));

/** A model's chance of toxic algae, 0 to 1. */
export const toxicColor = scale(0, 1, ['#2a1f45', '#7a1f5b', '#c9463d', '#f39a3e', '#fff0b0']);

/** Wave height in metres. */
export const WAVES = [0, 10] as const;
export const waveColor = scale(...WAVES, ['#1d1a45', '#46408f', '#7f73c4', '#b9abe4', '#e6dcfb']);
