// Recording waves together: what a visitor's browser sends, and the file the console saves.
const test = require('node:test');
const assert = require('node:assert');

const seen = (watched, waves) => ({ watched, crests: 3, between: 9.876, white: 0.2345, height: 1.234, speed: null, level: true, waves });
const wave = (id, time) => ({ id, at: 0, height: 1.111, speed: null, time });

test('a message tells new waves with their age, and never uses a number twice after the tracing starts anew', async () => {
  const { Diary } = await import('../public-app/src/cameras/waves/diary.ts');
  const diary = new Diary();
  assert.equal(diary.message(0), null);
  const now = 1_000_000;
  diary.add(seen(50, [wave(1, now - 90_000), wave(2, now - 5000)]), now);
  const first = diary.message(now);
  assert.deepEqual(first.waves, [{ id: 2, ago: 5, height: 1.11, speed: null }]);
  assert.deepEqual(first.samples, [{ ago: 0, crests: 3, white: 0.23, between: 9.88 }]);
  assert.deepEqual(first.summary, { waves: 2, height: 1.23, speed: null, between: 9.88, white: 0.23 });
  assert.deepEqual(diary.message(now + 1000).samples, []);
  diary.add(seen(2, [wave(2, now + 9000)]), now + 10_000);
  assert.notEqual(diary.message(now + 10_000).waves[0].id, 2);
});

test('a message stays within what the server takes', async () => {
  const { Diary } = await import('../public-app/src/cameras/waves/diary.ts');
  const diary = new Diary();
  for (let second = 0; second < 600; second++) diary.add(seen(second + 1, Array.from({ length: 900 }, (_, i) => wave(i, second * 1000))), second * 1000);
  const { waves, samples } = diary.message(600_000);
  assert.ok(waves.length <= 300 && samples.length <= 30 && samples.every((row) => row.ago <= 120));
});

test('a saved video starts at zero and goes on when the stream began anew', async () => {
  const { shiftTimes } = await import('../admin-app/src/pages/waves/mp4.ts');
  const box = (name, ...content) => {
    const body = Buffer.concat(content);
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length + 8);
    head.write(name, 4, 'latin1');
    return Buffer.concat([head, body]);
  };
  const piece = (time) => {
    const at = Buffer.alloc(12);
    at[0] = 1;
    at.writeBigUInt64BE(BigInt(time), 4);
    return new Uint8Array(Buffer.concat([box('moof', box('mfhd', Buffer.alloc(8)), box('traf', box('tfhd', Buffer.from([0, 0, 0, 0, 0, 0, 0, 1])), box('tfdt', at))), box('mdat', Buffer.alloc(5))])).buffer;
  };
  const clocks = new Map();
  const times = [90_000, 90_600, 100, 700].map((time) => {
    const made = piece(time);
    shiftTimes(made, clocks);
    return Number(Buffer.from(made).readBigUInt64BE(Buffer.from(made).indexOf('tfdt') + 8));
  });
  assert.deepEqual(times, [0, 600, 600, 1200]);
});
