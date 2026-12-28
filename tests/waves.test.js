// Following waves through a sea that is made up, so that the right answers are known.
const test = require('node:test');
const assert = require('node:assert');

const COLUMNS = 160, ROWS = 280, FULL = 720, HORIZON = 72, CAMERA = 12, ZOOM = 1000;
const VIEW = { top: 0.05, bottom: 0.05 + ROWS / FULL, horizon: [0.1, 0.1], height: CAMERA, heightError: 0.3, zoom: ZOOM / FULL, zoomed: false, water: [[0, 0.12], [1, 0.12], [1, 0.42], [0, 0.42]] };
const START = VIEW.top * FULL;

/** Waves of one height come in at 5 m/s, one every `every` seconds, and break from 170 m on. Foam fades behind them. */
function sea(at, { every = 10, tall = 1.5, horizon = HORIZON, rain = false } = {}) {
  const grey = new Uint8Array(COLUMNS * ROWS);
  for (let row = 0; row < ROWS; row++) {
    const below = START + row + 0.5 - horizon;
    let light = rain ? 104 : 170; // sky
    if (below > 0) {
      const from = (CAMERA * ZOOM) / below;
      light = rain ? 95 + 9 * Math.max(0, 1 - below / 8) : 95; // rain leaves a faint, soft horizon
      for (let n = Math.floor((at - 60) / every); n <= at / every + 1; n++) {
        const front = 250 - 5 * (at - n * every);
        if (front > 170 || front < 40) continue;
        const foot = (CAMERA * ZOOM) / front;
        const size = (tall * foot) / CAMERA;
        if (below <= foot && below > foot - size) light = 215;
        else if (from > front && from < Math.min(170, front + 25) && below <= foot - size) light = Math.max(light, 150 - 2 * (from - front));
      }
    }
    for (let x = 0; x < COLUMNS; x++) grey[row * COLUMNS + x] = light + ((x * 7 + row * 13 + Math.round(at * 8) * 5) % 9);
  }
  return { grey, columns: COLUMNS, rows: ROWS, at };
}

async function watch(seconds, options) {
  const { WaveTracker, typicalHeight, typicalSpeed } = await import('../public-app/src/cameras/waves/track.ts');
  const tracker = new WaveTracker(VIEW);
  for (let i = 0; i < seconds * 8; i++) tracker.add(sea(i / 8, options));
  return { tracker, height: typicalHeight(tracker.waves), speed: typicalSpeed(tracker.waves) };
}

test('counts each wave once, times them, and reads their height and speed', async () => {
  const { tracker, height, speed } = await watch(150);
  assert.ok(tracker.waves.length >= 13 && tracker.waves.length <= 17, `${tracker.waves.length} waves`);
  assert.ok(Math.abs(tracker.between - 10) < 0.5, `${tracker.between} s`);
  assert.ok(Math.abs(height - 1.5) < 0.4, `${height} m`);
  assert.ok(Math.abs(speed - 5) < 0.7, `${speed} m/s`);
  assert.ok(tracker.crests.length >= 1 && tracker.crests.length <= 3);
});

test('tells higher waves from lower ones', async () => {
  const low = await watch(120, { tall: 1 });
  const high = await watch(120, { tall: 2.5 });
  assert.ok(high.height > low.height * 1.8, `${low.height} m and ${high.height} m`);
});

test('gives no height when the horizon is not where it should be', async () => {
  const { tracker, height } = await watch(120, { horizon: HORIZON - 25 });
  assert.equal(tracker.tilt, null);
  assert.equal(height, null);
  assert.ok(tracker.waves.length > 0);
});

test('sees no waves in a still picture', async () => {
  const { WaveTracker } = await import('../public-app/src/cameras/waves/track.ts');
  const tracker = new WaveTracker(VIEW);
  const { grey } = sea(30);
  for (let i = 0; i < 200; i++) tracker.add({ grey, columns: COLUMNS, rows: ROWS, at: i / 8 });
  assert.equal(tracker.waves.length, 0);
});

test('rain that blurs the horizon does not stop the heights', async () => {
  const { tracker, height } = await watch(90, { rain: true });
  assert.ok(Math.abs(tracker.tilt * FULL) <= 4, `horizon off by ${tracker.tilt * FULL} rows`);
  assert.ok(height > 1 && height < 2.2, `height ${height}`);
});
