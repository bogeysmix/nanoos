'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { buildStageConfig } = require('../stage-config.js');

const DOMAIN = { rootDomain: 'example.org' };

test('production is kept and protected; a preview is disposable', () => {
  const prod = buildStageConfig('prod');
  assert.deepEqual([prod.retainPolicy, prod.tableProtected, prod.poolProtection], ['Retain', 'true', 'ACTIVE']);
  const preview = buildStageConfig('pr-42');
  assert.deepEqual([preview.retainPolicy, preview.tableProtected, preview.poolProtection], ['Delete', 'false', 'INACTIVE']);
});

test('without a domain every stage falls back to its CloudFront addresses', () => {
  for (const stage of ['prod', 'pr-7']) {
    const c = buildStageConfig(stage, { rootDomain: '' });
    assert.equal(c.hasDomains, 'false');
    assert.deepEqual(c.dnsRecords, []);
    assert.deepEqual(c.corsOrigins, ['*']);
  }
});

test('with a domain, production answers at the bare domain, www and admin, and only they may call the API', () => {
  const c = buildStageConfig('prod', DOMAIN);
  assert.equal(c.hasDomains, 'true');
  assert.deepEqual(c.publicHosts, ['example.org', 'www.example.org']);
  assert.equal(c.adminHost, 'admin.example.org');
  assert.equal(c.hostedZoneName, 'example.org.');
  assert.deepEqual(c.corsOrigins, ['https://example.org', 'https://www.example.org', 'https://admin.example.org']);
  assert.equal(c.dnsRecords.length, 6, 'an A and an AAAA record for each of the three names');
});

test('a test copy never takes the domain', () => {
  const c = buildStageConfig('pr-7', DOMAIN);
  assert.equal(c.hasDomains, 'false');
  assert.deepEqual(c.dnsRecords, []);
  assert.deepEqual(c.publicHosts, ['none']);
});

test('every other address is sent to the real one, on the same page', () => {
  const c = buildStageConfig('prod', DOMAIN);
  const ask = (code, host, uri) => new Function(`${code}; return handler;`)()({ request: { uri, headers: { host: { value: host } } } });
  assert.equal(ask(c.publicRedirect, 'example.org', '/shared/a-b_c').uri, '/index.html', 'a page is answered with the app');
  assert.equal(ask(c.publicRedirect, 'example.org', '/assets/index-1.js').uri, '/assets/index-1.js', 'a file is itself');
  assert.equal(ask(c.adminRedirect, 'admin.example.org', '/people').uri, '/people');
  assert.equal(ask(buildStageConfig('pr-7', DOMAIN).publicRedirect, 'abc.cloudfront.net', '/about').uri, '/index.html', 'a test copy sends nobody away');
  assert.equal(ask(c.publicRedirect, 'www.example.org', '/about').headers.location.value, 'https://example.org/about');
  assert.equal(ask(c.adminRedirect, 'admin.example.org', '/').uri, '/');
  assert.equal(ask(c.adminRedirect, 'abc.cloudfront.net', '/interview').headers.location.value, 'https://admin.example.org/interview');
});

test('alarms are emailed for production only, and only to a real address', () => {
  const before = process.env.ALERT_EMAIL;
  try {
    process.env.ALERT_EMAIL = 'ops@example.org';
    assert.equal(buildStageConfig('prod').alertSubscriptions.length, 1);
    assert.equal(buildStageConfig('pr-1').alertSubscriptions.length, 0);
    delete process.env.ALERT_EMAIL;
    assert.deepEqual(buildStageConfig('prod').alertSubscriptions, [], 'production deploys without an address');
    process.env.ALERT_EMAIL = 'not an address';
    assert.equal(buildStageConfig('prod').alertSubscriptions.length, 0);
  } finally {
    if (before === undefined) delete process.env.ALERT_EMAIL;
    else process.env.ALERT_EMAIL = before;
  }
});

test('the Lambdas may ask every model that can be chosen, and no other', () => {
  const c = buildStageConfig('prod');
  const ids = JSON.parse(c.analystModels).map((model) => model.id);
  assert.ok(ids.length > 0 && new Set(ids).size === ids.length);
  assert.deepEqual(c.analystProfiles.map((arn) => arn['Fn::Sub'].split('inference-profile/')[1]), ids);
  assert.deepEqual(c.analystFoundationModels.map((arn) => `us.${arn.split('foundation-model/')[1]}`), ids);
});

test('unknown stages are refused', () => {
  for (const stage of ['dev', 'pr-abc', 'production']) assert.throws(() => buildStageConfig(stage));
});
