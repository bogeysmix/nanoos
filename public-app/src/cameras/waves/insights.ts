// What the numbers mean, using findings from papers on breaking waves by Roxanne Carini and co-authors. The findings are
// about Duck, North Carolina, where they were measured. Applying them to these beaches is ours, so the page says which is which.

export interface Paper { cite: string; title: string; url: string }

export const PAPERS = {
  depth: { cite: 'Carini, Chickadel and Jessup, 2021', title: 'Surf Zone Waves at the Onset of Breaking: 2. Predicting Breaking and Breaker Type', url: 'https://doi.org/10.1029/2020JC016935' },
  energy: { cite: 'Carini, Chickadel, Jessup and Thomson, 2015', title: 'Estimating wave energy dissipation in the surf zone using thermal infrared imagery', url: 'https://doi.org/10.1002/2014JC010561' },
  gauging: { cite: 'Buscombe, Carini, Harrison, Chickadel and Warrick, 2020', title: 'Optical wave gauging using deep neural networks', url: 'https://doi.org/10.1016/j.coastaleng.2019.103593' },
} satisfies Record<string, Paper>;

/** Wave height over water depth as breaking starts: 0.63 to 0.71 for spilling waves and 0.73 to 0.81 for plunging ones (2021). */
const HEIGHT_TO_DEPTH = [0.63, 0.81] as const;

/** Metres of water, least and most, in which a wave of this height starts to break. */
export const breakingDepth = (height: number): [number, number] => [height / HEIGHT_TO_DEPTH[1], height / HEIGHT_TO_DEPTH[0]];

const SEAWATER = 1025, GRAVITY = 9.81;
/** Kilowatts carried by each metre along the crest, from the average of the highest third and the speed. Linear theory. */
export const power = (height: number, speed: number) => ((SEAWATER * GRAVITY * (height / Math.SQRT2) ** 2) / 8 * speed) / 1000;
