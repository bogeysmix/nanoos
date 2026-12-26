// What the cameras page says about light and about the instruments near a camera.
const test = require('node:test');
const assert = require('node:assert');

const WESTPORT = { lat: 46.886, lon: -124.126 };
const NOW = Date.parse('2026-12-26T03:00:00Z');

test('knows when it is dark at a camera, and until when', async () => {
  const { light, sunHeight } = await import('../public-app/src/cameras/sun.ts');
  const night = light(WESTPORT.lat, WESTPORT.lon, NOW);
  assert.equal(night.light, false);
  // Civil dawn at Westport on 26 December is a little after 7:20 Pacific.
  assert.ok(Math.abs(night.until - Date.parse('2026-12-26T15:23:00Z')) < 6 * 60e3, new Date(night.until).toISOString());
  assert.equal(light(WESTPORT.lat, WESTPORT.lon, Date.parse('2026-12-26T20:00:00Z')).light, true);
  // At noon in June the sun stands at 90 - latitude + 23.4 degrees.
  assert.ok(Math.abs(sunHeight(WESTPORT.lat, WESTPORT.lon, Date.parse('2026-06-21T20:18:00Z')) - 66.55) < 0.2);
});

test('takes the nearest fresh reading, and leaves out silent stations', async () => {
  const { nearby } = await import('../public-app/src/cameras/nearby.ts');
  const buoy = (name, lat, newestDataAt, waveHeight, temperature) => ({ name, lat, lon: -124.3, newestDataAt, latest: { waveHeight, temperature } });
  const fresh = '2026-12-26T01:00:00Z';
  const found = nearby(WESTPORT, [], [buoy('silent', 46.9, '2026-11-08T00:00:00Z', 9, 9), buoy('near', 47, fresh, 3, null), buoy('far', 44, fresh, 5, 11)], NOW);
  assert.equal(found.waves.name, 'near');
  assert.equal(found.water.name, 'far');
  assert.ok(found.water.km > 310 && found.water.km < 330);
  assert.equal(found.tide, null);
});

test('goes by the time in the playlist, since a camera that is down still answers', async () => {
  const { filmedAt, judge } = await import('../public-app/src/cameras/footage.ts');
  const playlist = '#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXT-X-PROGRAM-DATE-TIME:2026-12-26T00:34:00.000+0000\n#EXTINF:6.0,\na.ts\n#EXT-X-PROGRAM-DATE-TIME:2026-12-26T00:34:06Z\n#EXTINF:6.0,\nb.ts\n#EXTINF:6.0,\nc.ts\n';
  const at = filmedAt(playlist);
  assert.equal(at, Date.parse('2026-12-26T00:34:18Z'));
  assert.equal(judge(at, at + 60e3).status, 'live');
  assert.equal(judge(at, at + 14 * 3600e3).status, 'recent');
  assert.equal(judge(Date.parse('2026-11-08T20:47:00Z'), NOW).status, 'down');
  assert.equal(filmedAt('#EXTM3U\n#EXTINF:6,\na.ts\n'), null);
  assert.equal(judge(null, NOW).status, 'down');
});
