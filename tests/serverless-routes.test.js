'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const yml = fs.readFileSync(path.join(__dirname, '..', 'serverless.yml'), 'utf8');
const routeMethods = [...yml.matchAll(/httpApi:\s*\{\s*method:\s*"?([A-Za-z*]+)"?/g)].map((m) => m[1].toUpperCase());

// A browser's CORS preflight is an OPTIONS request with no token. A catch-all route with the
// token check also catches it, answers 401, and every signed-in call from the web apps fails.
test('no API route catches OPTIONS, so browser preflight is never asked for a token', () => {
  assert.ok(routeMethods.length > 0, 'expected to find httpApi routes in serverless.yml');
  for (const method of routeMethods) {
    assert.ok(!['*', 'ANY', 'OPTIONS'].includes(method), `route method "${method}" would swallow CORS preflight`);
  }
  assert.ok(!/method:\s*["']?\*/.test(yml), 'found method "*" in serverless.yml');
});

test('every method the browser is allowed to use has a route', () => {
  const allowed = yml.match(/allowedMethods:\s*\[([^\]]+)\]/)[1].split(',').map((m) => m.trim()).filter((m) => m !== 'OPTIONS');
  assert.deepEqual([...new Set(routeMethods)].sort(), allowed.sort());
});
