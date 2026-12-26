import type { View } from './track';

/**
 * What each camera sees, read off its picture on 25 December 2026. A camera that is turned or zoomed needs new numbers;
 * the tracker checks the horizon and gives no heights while it is not where it should be.
 *
 * The heights of the cameras are worked out from people on the beach: someone of 1.7 m, whose feet are `d` rows below
 * the horizon and who is `p` rows tall, puts the camera at 1.7 * d / p. A surveyed height would be better.
 *
 * `zoom` is a guess that fits: with it, waves come in about as fast as waves of their height should, by the theory of
 * shallow water. So the speeds are right on the whole only as far as that theory and the heights are. The two Westport
 * views were fitted apart and agreed. Two landmarks at known distances would settle it.
 */
export const VIEWS: Record<string, View> = {
  westport_north: {
    top: 0.05, bottom: 0.37, horizon: [0.0806, 0.0806], height: 12, heightError: 0.35, zoom: 1.8, zoomed: false,
    water: [[0, 0.1], [1, 0.1], [1, 0.12], [0.8, 0.18], [0.5, 0.26], [0, 0.37]],
  },
  westport_south: {
    top: 0.08, bottom: 0.46, horizon: [0.1236, 0.1146], height: 12, heightError: 0.35, zoom: 1.8, zoomed: false,
    water: [[0, 0.145], [1, 0.135], [1, 0.45], [0, 0.33]],
  },
  newport_shilo: {
    top: 0.12, bottom: 0.9, horizon: null, height: null, heightError: 0, zoom: null, zoomed: true,
    water: [[0, 0.12], [1, 0.12], [1, 0.82], [0.6, 0.84], [0, 0.9]],
  },
  bastendorff: {
    top: 0.29, bottom: 0.67, horizon: [0.325, 0.3185], height: 35, heightError: 0.25, zoom: 3, zoomed: false,
    water: [[0, 0.355], [0.5, 0.355], [0.5, 0.43], [1, 0.43], [1, 0.57], [0.5, 0.6], [0, 0.66]],
  },
};
