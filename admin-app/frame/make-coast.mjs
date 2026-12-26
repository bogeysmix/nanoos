// Makes coast.json, the land the dashboard's map draws. Only needed to change the area or the detail:
//   mkdir /tmp/atlas && cd /tmp/atlas && npm init -y && npm i us-atlas world-atlas topojson-client d3-geo
//   cp <repo>/admin-app/frame/make-coast.mjs . && node make-coast.mjs <repo>/admin-app/frame/coast.json
// The shapes are public domain: the US Census Bureau's states and, for Canada and Mexico, Natural Earth's countries.
import { readFileSync, writeFileSync } from 'node:fs';
import { geoIdentity, geoStream } from 'd3-geo';
import { feature } from 'topojson-client';

const AREA = [[-133, 30.5], [-114, 51.5]];
const STATES = { 53: 'Washington', 41: 'Oregon', '06': 'California', 16: 'Idaho', 32: 'Nevada', 30: 'Montana', '04': 'Arizona' };
const read = (file) => JSON.parse(readFileSync(new URL(`./node_modules/${file}`, import.meta.url)));

/** The rings of a shape inside the area, as [lon, lat] to three decimals (about 100 m). */
function rings(shape) {
  const found = [];
  let ring = null;
  const sink = {
    polygonStart() {}, polygonEnd() {}, sphere() {},
    lineStart() { ring = []; },
    lineEnd() { if (ring.length > 3) found.push(ring); ring = null; },
    point(x, y) {
      const at = [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000];
      const last = ring?.at(-1);
      if (ring && !(last && last[0] === at[0] && last[1] === at[1])) ring.push(at);
    },
  };
  geoStream(shape, geoIdentity().clipExtent(AREA).stream(sink));
  return found;
}

const states = read('us-atlas/states-10m.json');
const countries = read('world-atlas/countries-10m.json');
const land = [
  ...feature(states, states.objects.states).features.filter((f) => STATES[f.id]).map((f) => ({ name: STATES[f.id], rings: rings(f) })),
  ...feature(countries, countries.objects.countries).features.filter((f) => ['Canada', 'Mexico'].includes(f.properties.name)).map((f) => ({ name: f.properties.name, rings: rings(f) })),
];
writeFileSync(process.argv[2], JSON.stringify(land));
