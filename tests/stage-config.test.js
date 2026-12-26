'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { buildStageConfig } = require('../stage-config.js');

const DOMAIN = { rootDomain: 'example.org', prodCert: 'arn:prod', previewCert: 'arn:preview' };

test('production is kept and protected; a preview is disposable', () => {
  const prod = buildStageConfig('prod');
  assert.deepEqual([prod.retainPolicy, prod.tableProtected, prod.poolProtection], ['Retain', 'true', 'ACTIVE']);
  const preview = buildStageConfig('pr-42');
  assert.deepEqual([preview.retainPolicy, preview.tableProtected, preview.poolProtection], ['Delete', 'false', 'INACTIVE']);
});

test('without a domain every stage falls back to its CloudFront addresses', () => {
  for (const stage of ['prod', 'pr-7']) {
    const c = buildStageConfig(stage, { rootDomain: '', prodCert: '', previewCert: '' });
    assert.equal(c.hasDomains, 'false');
    assert.deepEqual(c.dnsRecords, []);
    assert.deepEqual(c.corsOrigins, ['*']);
  }
  assert.equal(buildStageConfig('prod', { ...DOMAIN, prodCert: '' }).hasDomains, 'false', 'a domain without its certificate is not used');
});

test('with a domain, production answers at the bare domain, www and admin, and only they may call the API', () => {
  const c = buildStageConfig('prod', DOMAIN);
  assert.deepEqual(c.publicHosts, ['example.org', 'www.example.org']);
  assert.equal(c.adminHost, 'admin.example.org');
  assert.equal(c.hostedZoneName, 'example.org.');
  assert.deepEqual(c.corsOrigins, ['https://example.org', 'https://www.example.org', 'https://admin.example.org']);
  assert.equal(c.dnsRecords.length, 6, 'an A and an AAAA record for each of the three names');
});

test('each preview gets its own addresses, and the local apps may call it', () => {
  const c = buildStageConfig('pr-7', DOMAIN);
  assert.deepEqual(c.publicHosts, ['pr-7-public.preview.example.org']);
  assert.equal(c.adminHost, 'pr-7-admin.preview.example.org');
  assert.ok(c.corsOrigins.includes('http://localhost:5183'));
  assert.equal(c.edgeCertArn, 'arn:preview');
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

test('unknown stages are refused', () => {
  for (const stage of ['dev', 'pr-abc', 'production']) assert.throws(() => buildStageConfig(stage));
});
