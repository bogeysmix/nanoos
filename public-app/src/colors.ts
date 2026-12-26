// The two color scales. Both run dark to light, so they still read in gray and for color-blind visitors.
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
export const TEMPERATURE = [4, 18] as const;
export const temperatureColor = scale(...TEMPERATURE, ['#042333', '#2c3395', '#744992', '#b15f82', '#eb7958', '#fbb43d', '#e8fa5b']);
