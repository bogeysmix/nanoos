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
  const { valueAround } = await load();
  const at = (h) => Date.parse('2026-10-01T00:00:00Z') + h * 3600e3;
  const values = [5, null, null, null, null, 0];
  assert.deepEqual([0, 2, 3, 4, 5].map((h) => valueAround({ startAt: '2026-10-01T00:00:00Z' }, values, at(h))), [5, 5, 5, null, 0]);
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

test('reads a period from the address, and keeps it inside the record', async () => {
  const { dayNumber, fit, isoDay, lengthOf, past, PRESETS, readPeriod, writePeriod } = await import('../public-app/src/period.ts');
  const today = dayNumber('2026-12-26T03:00:00Z');
  const first = today - 1825;
  const read = (text) => { const p = readPeriod(new URLSearchParams(text), first, today); return [isoDay(p.from), isoDay(p.to), p.preset]; };
  assert.deepEqual(read(''), ['2026-11-27', '2026-12-26', '30-days']);
  assert.deepEqual(read('period=1-year'), ['2025-12-27', '2026-12-26', '1-year']);
  assert.deepEqual(read('from=2023-01-01&to=2023-01-20'), ['2023-01-01', '2023-01-20', undefined]);
  assert.deepEqual(read('from=2023-01-20&to=2023-01-01'), ['2023-01-01', '2023-01-20', undefined]);
  for (const odd of ['from=2023-01-01', 'from=x&to=y', 'from=1999-01-01&to=1999-02-01', 'period=forever']) assert.equal(read(odd)[2], '30-days');
  assert.equal(read('from=2010-01-01&to=2030-01-01')[0], isoDay(first));
  assert.equal(read('from=2010-01-01&to=2030-01-01')[1], isoDay(today));
  assert.equal(lengthOf(fit(today, today, first, today)), 3);
  assert.deepEqual(writePeriod(past(PRESETS[0], today)), {});
  assert.deepEqual(writePeriod({ from: today - 9, to: today }), { from: '2026-12-17', to: '2026-12-26' });
});

test('asks the API for no more than it can answer, and offers no period longer than the record', async () => {
  const { dayNumber, gliderPaths, panelPath, past, PRESETS, presetsFor, sameSeason } = await import('../public-app/src/period.ts');
  const today = dayNumber('2026-12-26');
  assert.equal(panelPath('buoys', past(PRESETS[0], today)), '/public/panels/buoys');
  assert.equal(panelPath('buoys', past(PRESETS[2], today)), '/public/panels/buoys?from=2025-12-27&to=2026-12-26');
  assert.equal(gliderPaths(past(PRESETS[1], today)).length, 1);
  assert.deepEqual(gliderPaths(past(PRESETS[3], today)), ['/public/panels/gliders?from=2021-11-12&to=2022-02-11', '/public/panels/gliders?from=2026-09-26&to=2026-12-26']);
  assert.deepEqual(presetsFor(today - 29, today).map((p) => p.id), ['30-days']);
  assert.deepEqual(presetsFor(today - 1000, today).map((p) => p.id), ['30-days', '3-months', '1-year', '5-years']);
  assert.ok(sameSeason(Date.parse('2026-12-10'), Date.parse('2021-12-28')));
  assert.ok(!sameSeason(Date.parse('2026-10-03'), Date.parse('2021-12-15')));
});

test('finds a storm in daily values by the highest hour of the day', async () => {
  const { coastOver, highest, indexAt, timeAt, valueAround } = await load();
  const item = { startAt: '2024-11-01T00:00:00Z', stepHours: 24 };
  const top = highest(item, [0.1, 0.4, 0.2], [0.2, 1.5, 0.3]);
  assert.equal(top.value, 1.5);
  assert.equal(new Date(top.at).toISOString(), '2024-11-02T12:00:00.000Z');
  assert.equal(indexAt(item, timeAt(item, 2)), 2);
  assert.equal(valueAround(item, [1, null, 3], timeAt(item, 1)), null); // yesterday is not today
  assert.equal(valueAround({ startAt: item.startAt }, [1, null, null], Date.parse('2024-11-01T02:00:00Z')), 1);
  const gauge = (anomaly) => ({ anomaly });
  assert.equal(coastOver([gauge([0.2, 0.4]), gauge([null, null, 0.9, null])]).reporting, 1);
});

const station = (id, lat, values, more = {}) => ({ id, name: id, lat, lon: -124, startAt: '2026-10-01T00:00:00Z', newestDataAt: '2026-10-31T00:00:00Z', latest: { windSpeed: 5, windGust: null }, windSpeed: values, windDirection: values.map(() => 270), ...more });

test('weather stations share one clock, whenever each of them went silent', async () => {
  const { along, clockOf } = await import('../public-app/src/weather.ts');
  const silent = station('silent', 44, [1, 2, 3, 4]);
  const now = station('now', 45, [5, 6, 7, 8], { startAt: '2026-10-01T02:00:00Z' });
  assert.equal(clockOf([silent, now]), now);
  assert.deepEqual(along(now, silent, 'windSpeed'), [3, 4, null, null]);
});

test('the strip spreads its stations along the coast and keeps the chosen one', async () => {
  const { spread } = await import('../public-app/src/weather.ts');
  const all = [40, 41, 42, 43, 44, 45].map((lat) => station(`s${lat}`, lat, lat % 2 ? [1, null] : [1, 1]));
  assert.deepEqual(spread(all, 'windSpeed', 3).map((s) => s.id), ['s44', 's42', 's40']);
  assert.deepEqual(spread(all, 'windSpeed', 3, 's43').map((s) => s.id), ['s44', 's43', 's40']);
});

test('the strongest wind is never an old one', async () => {
  const { strongest } = await import('../public-app/src/weather.ts');
  const old = station('old', 44, [1], { newestDataAt: '2026-10-29T00:00:00Z', latest: { windSpeed: 30, windGust: 40 } });
  assert.equal(strongest([old, station('b', 45, [1])], NOW).station.id, 'b');
  assert.equal(strongest([old], NOW), null);
});

test('warnings are kept if they touch the area, are not over, or could not be placed', async () => {
  const { grouped, recent } = await import('../public-app/src/weather.ts');
  const box = { west: -128, east: -122, south: 40, north: 49 };
  const zone = (south, north) => [{ west: -125, east: -124, south, north }];
  const warn = (name, severity, zones, endsAt = '2026-11-02T00:00:00Z') => ({ id: name + severity, name, severity, zones, endsAt });
  const groups = grouped([warn('Gale', 'Moderate', zone(39, 41)), warn('Flood', 'Severe', []), warn('Surf', 'Minor', zone(30, 33)), warn('Gale', 'Moderate', zone(45, 46), '2026-10-30T00:00:00Z')], box, NOW);
  assert.deepEqual(groups.map((g) => [g.name, g.warnings.length]), [['Flood', 1], ['Gale', 1]]);
  assert.equal(recent('2026-10-31T00:20:00Z', NOW), false);
});

test('a forecast day is put together with its night', async () => {
  const { days } = await import('../public-app/src/weather.ts');
  const half = (name, daytime, temperature, windHigh) => ({ name, daytime, temperature, windHigh, rainChance: null, startAt: name, summary: '' });
  const found = days({ periods: [half('Tonight', false, 5, 9), half('Saturday', true, 10, 4), half('Saturday Night', false, 6, 7)] });
  assert.deepEqual(found.map((d) => [d.name, d.high, d.low, d.wind]), [['Tonight', null, 5, 9], ['Saturday', 10, 6, 7]]);
});

test('a month is ranked among the same months of other years', async () => {
  const { rankOf } = await load();
  const months = Array.from({ length: 12 }, (_, i) => [{ month: `${2015 + i}-11`, anomaly: 99 }, { month: `${2015 + i}-12`, anomaly: i }]).flat();
  assert.deepEqual(rankOf(months, months.at(-1)), { place: 1, of: 12 });
  assert.deepEqual(rankOf(months, months[1]), { place: 12, of: 12 });
  assert.equal(rankOf(months.slice(-6), months.at(-1)), null);
});

test('one place finds its instruments: itself, or the nearest with something to say', async () => {
  const { nearestTo, placesOf, kmBetween } = await import('../public-app/src/place.ts');
  const at = (id, lat, more) => ({ id, name: id, state: 'WA', lat, lon: -124, ...more });
  const place = at('a', 45);
  const all = [at('b', 45.1, { silent: true }), at('c', 46), at('d', 48)];
  assert.equal(nearestTo(place, all).id, 'b');
  assert.equal(nearestTo(place, all, (s) => !s.silent).id, 'c');
  assert.equal(nearestTo(place, [at('b', 45.1, { silent: true })], (s) => !s.silent).id, 'b'); // better an old reading than none
  assert.equal(nearestTo(at('d', 45), all).id, 'd');
  assert.equal(nearestTo(undefined, all), undefined);
  assert.ok(Math.abs(kmBetween(at('x', 45), at('y', 46)) - 111.2) < 0.1);
  const groups = placesOf([{ label: 'shore', items: [at('a', 45), at('c', 46)] }, { label: 'sea', items: [at('e', 45.01)] }]);
  assert.deepEqual(groups.map((g) => g.items.map((s) => s.id)), [['c', 'a']]); // one that stands with another is listed once
});

test('a warning card holds every area, by the hours they share, and knows the place', async () => {
  const { cardOf, grouped, middles } = await import('../public-app/src/weather.ts');
  const box = { west: -128, east: -122, south: 40, north: 49 };
  const zone = (id, south, north) => ({ id, name: id, west: -125, east: -124, south, north, lat: (south + north) / 2, lon: -124.5 });
  const warn = (id, areas, zones, startsAt, endsAt) => ({ id, name: 'Gale Warning', severity: 'Moderate', areas, zones, startsAt, endsAt });
  const [a, b] = ['2026-10-31T06:00:00Z', '2026-11-02T00:00:00Z'];
  const [group] = grouped([warn(1, 'North; Middle', [zone('n', 46, 47), zone('m', 44, 45)], a, b), warn(2, 'South', [zone('s', 41, 42)], a, b), warn(3, 'South', [zone('s', 41, 42)], b, '2026-11-03T00:00:00Z')], box, NOW);
  const card = cardOf(group, { lat: 41.5, lon: -124.2 });
  assert.deepEqual(card.windows.map((w) => w.areas), [['North', 'Middle', 'South'], ['South']]);
  assert.deepEqual([card.areas, card.here.length], [3, 2]);
  assert.equal(cardOf(group, { lat: 48.5, lon: -124.2 }).here.length, 0);
  assert.equal(cardOf({ ...group, warnings: [warn(4, 'Somewhere', [], a, b)] }, { lat: 48, lon: -124 }).here.length, 1); // nobody could place it
  assert.deepEqual(middles(group).map((z) => z.id), ['n', 'm', 's']);
});

test('a place reads the stretch of coast it lies on, or the nearest', async () => {
  const { stretchAt } = await load();
  const stretches = [{ id: 'oregon', south: 42, north: 46.25 }, { id: 'washington', south: 46.25, north: 48.5 }];
  assert.deepEqual([44.6, 47, 49.2, 40.8].map((lat) => stretchAt(stretches, lat).id), ['oregon', 'washington', 'washington', 'oregon']);
  assert.equal(stretchAt([], 45), undefined);
});

test('a growing season needs four of its six months, and is placed among the others', async () => {
  const { growingSeasons, thirdOf } = await load();
  const months = (year, list, above) => list.map((n) => ({ month: `${year}-${String(n).padStart(2, '0')}`, above }));
  assert.deepEqual(growingSeasons([...months(2024, [1, 4, 5, 6], 0.9), ...months(2025, [3, 4, 5, 7, 9, 10], 0.25)]), [{ year: 2025, above: 0.25, months: 4 }]);
  const all = Array.from({ length: 12 }, (_, i) => i);
  assert.deepEqual([0, 5, 11].map((v) => thirdOf(all, v)), ['less', 'usual', 'more']);
  assert.equal(thirdOf([1, 2, 3], 3), null);
});

test('a map is averaged around a place, and says nothing where it has nothing', async () => {
  const { meanNear } = await load();
  const field = { west: -125, north: 41, step: 1, width: 2, values: [0.2, null, 0.6, 0.8] };
  assert.equal(meanNear(field, { lat: 41, lon: -125 }, 40), 0.2);
  assert.ok(Math.abs(meanNear(field, { lat: 40.5, lon: -125 }, 60) - 0.4) < 1e-9);
  assert.equal(meanNear(field, { lat: 47, lon: -124 }, 40), null);
});
