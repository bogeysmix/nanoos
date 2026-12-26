// The sentences on the main page are worked out from the data. These check the working out.
const test = require('node:test');
const assert = require('node:assert');

const load = () => import('../public-app/src/analysis.ts');
const START = Date.parse('2026-10-01T00:00:00Z');

/** A glider going out and back between two longitudes, half a day at a time. */
function glider(trips, steps = 12) {
  const columns = [];
  trips.forEach((temperature, trip) => {
    for (let i = 0; i < steps; i++) {
      const out = i / steps;
      columns.push({ at: new Date(START + columns.length * 12 * 3600e3).toISOString(), lat: 41, lon: -124.5 - 2 * (trip % 2 ? 1 - out : out), temperature: Array(20).fill(temperature) });
    }
  });
  return { depthStep: 10, columns };
}
const gauge = (name, value, newestDataAt = '2026-10-31T00:00:00Z') => ({ name, startAt: '2026-10-01T00:00:00Z', newestDataAt, anomaly: Array(720).fill(value) });
const NOW = Date.parse('2026-10-31T01:00:00Z');

test('a glider record is cut where it turns round', async () => {
  const { crossings } = await load();
  const found = crossings(glider([12, 13, 14, 15]));
  assert.equal(found.length, 4);
  assert.ok(found.every((c, i) => !i || c.from >= found[i - 1].from));
});

test('warming compares the same places, with a crossing about a month older', async () => {
  const { crossings, earlierThan, warming } = await load();
  const all = crossings(glider([10, 11, 12, 13, 14], 24)); // 12 days a crossing
  const later = all.at(-1);
  const earlier = earlierThan(all, later);
  assert.equal(earlier, all[1]); // 36 days, the first that is at least 25
  assert.ok(Math.abs(warming(earlier, later, 10) - 3) < 0.15);
});

test('nothing is said about warming when the crossings never met', async () => {
  const { crossings, warming } = await load();
  const [here] = crossings(glider([12]));
  const there = { ...here, columns: here.columns.map((c) => ({ ...c, lat: 47 })) };
  assert.equal(warming(here, there, 10), null);
});

test('the headline follows the gauges and leaves out silent ones', async () => {
  const { coastNow } = await load();
  assert.equal(coastNow([gauge('a', 0.4), gauge('b', 0.3)], NOW).state, 'above');
  assert.equal(coastNow([gauge('a', 0.4), gauge('b', -0.3)], NOW).state, 'mixed');
  assert.equal(coastNow([gauge('a', 0.01), gauge('b', -0.02)], NOW).state, 'close');
  const now = coastNow([gauge('a', 0.4), gauge('old', -0.3, '2026-10-20T00:00:00Z')], NOW);
  assert.deepEqual([now.state, now.reporting], ['above', 1]);
  assert.equal(coastNow([gauge('old', 0.4, '2026-10-20T00:00:00Z')], NOW).state, 'silent');
});

test('a map is averaged by area, inside the box only', async () => {
  const { overMap } = await load();
  const field = { west: -126, north: 60, step: 30, width: 2, height: 3, values: [1, 9, 4, null, -2, 9] };
  const all = overMap(field, { west: -130, east: -120, south: 0, north: 60 });
  const [a, b, c] = [0.5, Math.cos(Math.PI / 6), 1];
  assert.ok(Math.abs(all.mean - (1 * a + 4 * b - 2 * c) / (a + b + c)) < 1e-9);
  assert.ok(Math.abs(all.above - (a + b) / (a + b + c)) < 1e-9);
  assert.equal(overMap(field, { west: 0, east: 1, south: 0, north: 1 }), null);
});

test('an hour a buoy skipped is filled from just before it, and no further', async () => {
  const { hourly } = await load();
  const at = (h) => Date.parse('2026-10-01T00:00:00Z') + h * 3600e3;
  const values = [5, null, null, null, null, 0];
  assert.deepEqual([0, 2, 3, 4, 5].map((h) => hourly('2026-10-01T00:00:00Z', values, at(h))), [5, 5, 5, null, 0]);
});

test('opens on the Pacific Northwest, and offers another area once it has gauges', async () => {
  const { AREAS, inside, offered } = await import('../public-app/src/coast/areas.ts');
  const north = { lon: -124.6, lat: 48.4 };
  const south = [{ lon: -117.2, lat: 32.7 }, { lon: -118.3, lat: 33.7 }, { lon: -120.8, lat: 35.2 }];
  assert.equal(AREAS[0].path, '/');
  assert.deepEqual(offered([]).map((a) => a.id), ['pacific-northwest']);
  assert.deepEqual(offered([north, ...south.slice(1)]).map((a) => a.id), ['pacific-northwest']);
  assert.deepEqual(offered([north, ...south]).map((a) => a.id), ['pacific-northwest', 'southern-california']);
  // Humboldt Bay stands in both the first two areas.
  assert.deepEqual(AREAS.map((a) => inside(a, { lon: -124.2, lat: 40.8 })), [true, true, false]);
});
