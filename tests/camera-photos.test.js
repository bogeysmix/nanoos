// Hopping between cameras, and picking the photos to lay over each other.
const test = require('node:test');
const assert = require('node:assert');

const photo = (at) => ({ at, url: `/photos/${at}`, small: `/photos-small/${at}` });

test('takes the photo nearest to the hour on the coast’s own clock, one a day', async () => {
  const { byDay, nearestHour } = await import('../shared/src/photos/photo.ts');
  const photos = ['2026-12-23T19:10:00Z', '2026-12-23T20:10:00Z', '2026-12-24T22:10:00Z', '2026-12-26T00:10:00Z'].map(photo);
  // Noon in the Pacific is 20:00 UTC in winter. The last one is of 4 PM on the 25th, too far from noon.
  assert.deepEqual(byDay(photos, 12).map((p) => p.at), ['2026-12-23T20:10:00Z', '2026-12-24T22:10:00Z']);
  assert.deepEqual(byDay(photos, 16).map((p) => p.at), ['2026-12-24T22:10:00Z', '2026-12-26T00:10:00Z']);
  assert.equal(nearestHour([15, 16], 12), 15);
  assert.equal(nearestHour([], 12), 12);
});

test('opens with the month that the most years have, first year against last', async () => {
  const { openingPair } = await import('../shared/src/photos/photo.ts');
  const months = ['2025-11', '2025-12', '2026-11', '2026-12', '2027-01'];
  assert.deepEqual(openingPair(months), { month: '12', first: '2025-12', second: '2026-12' });
  assert.deepEqual(openingPair(months, '01'), { month: '01', first: '2027-01', second: '2027-01' });
  assert.equal(openingPair([]), null);
});

test('says how far and which way the next camera is', async () => {
  const { alongTheCoast, elsewhere, hop, spread } = await import('../public-app/src/cameras/hops.ts');
  const [westport, newport, sea] = [{ id: 'w', lat: 46.9, lon: -124.1 }, { id: 'n', lat: 44.6, lon: -124.1 }, { id: 's', lat: 46.9, lon: -131 }];
  const down = hop(westport, newport);
  assert.equal(down.way, 'south');
  assert.ok(down.km > 250 && down.km < 260 && down.dy === 1);
  assert.equal(hop(westport, sea).way, 'west');
  assert.deepEqual(alongTheCoast([newport, westport]).map((c) => c.id), ['w', 'n']);
  assert.equal(elsewhere([westport, newport], 'w').id, 'n');
  const apart = spread([{ x: 10, y: 10 }, { x: 10, y: 10 }, { x: 90, y: 10 }], 16);
  assert.deepEqual(apart.map((m) => m.y).sort((a, b) => a - b), [10, 10, 26]);
});
