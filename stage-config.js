'use strict';
// The stage switch. Everything that differs between `prod` and `pr-<n>` is decided here
// and nowhere else. serverless.yml reads the result as ${self:custom.stageConfig.*}.

const SERVICE = 'nanoos';
const REGION = 'us-east-1';

// NO DOMAIN YET. While ROOT_DOMAIN or a certificate below is empty, that kind of stage runs on its own
// *.cloudfront.net addresses and everything works. To switch the domain on: README, "Putting it on a domain".
//   production: <domain>, www.<domain> and admin.<domain>
//   a preview:  pr-<n>-public.preview.<domain> and pr-<n>-admin.preview.<domain>
const ROOT_DOMAIN = '';
// Both come from infra/edge-certificate-stack.yml, in us-east-1 (CloudFront accepts no other region).
const PROD_EDGE_CERT_ARN = '';
const PREVIEW_EDGE_CERT_ARN = '';

// The one model the interviewer may ask (handlers/interviews.py): an Amazon Bedrock inference profile. "us." keeps
// every request inside the United States. A model the account has never used has to be used once by somebody who
// may subscribe to it, and some also need data retention turned on, before a Lambda can: README, "The interview".
const INTERVIEW_MODEL = 'us.anthropic.claude-sonnet-5';

// The fixed hosted zone ID AWS uses for every CloudFront alias record.
const CLOUDFRONT_ZONE_ID = 'Z2FDTNDATAQYW2';
const DEV_ORIGINS = ['http://localhost:5183', 'http://localhost:5184'];

// Who is emailed when production needs looking at. The address is NOT written here: this repository is
// public. It comes from ALERT_EMAIL in the environment of whatever deploys. Without one, alarms still go
// red in CloudWatch and nobody is emailed.
const AN_ADDRESS = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const alertEmail = () => (AN_ADDRESS.test(process.env.ALERT_EMAIL || '') ? process.env.ALERT_EMAIL : '');

function buildStageConfig(stage, settings = {}) {
  const isProd = stage === 'prod';
  const isPreview = /^pr-\d+$/.test(stage);
  if (!isProd && !isPreview) {
    throw new Error(`Unknown stage "${stage}". Use "prod" or "pr-<number>".`);
  }
  const { rootDomain = ROOT_DOMAIN, prodCert = PROD_EDGE_CERT_ARN, previewCert = PREVIEW_EDGE_CERT_ARN } = settings;
  const edgeCertArn = isProd ? prodCert : previewCert;
  const hasDomains = Boolean(rootDomain && edgeCertArn);
  const publicHosts = isProd ? [rootDomain, `www.${rootDomain}`] : [`${stage}-public.preview.${rootDomain}`];
  const adminHost = isProd ? `admin.${rootDomain}` : `${stage}-admin.preview.${rootDomain}`;
  const devOrigins = isProd ? [] : DEV_ORIGINS;
  const records = (names, distribution) => names.flatMap((Name) => ['A', 'AAAA'].map((Type) => ({
    Name,
    Type,
    AliasTarget: { DNSName: { 'Fn::GetAtt': [distribution, 'DomainName'] }, HostedZoneId: CLOUDFRONT_ZONE_ID },
  })));

  return {
    service: SERVICE,
    region: REGION,
    stage,
    isProd,
    retainPolicy: isProd ? 'Retain' : 'Delete',
    // Production's tables and user pool cannot be deleted until this is turned off on them by hand.
    tableProtected: isProd ? 'true' : 'false',
    poolProtection: isProd ? 'ACTIVE' : 'INACTIVE',
    alertSubscriptions: isProd && alertEmail() ? [{ Protocol: 'email', Endpoint: alertEmail() }] : [],
    hasDomains: hasDomains ? 'true' : 'false',
    edgeCertArn: edgeCertArn || 'none',
    // Route 53 looks the hosted zone up by this name (note the trailing dot).
    hostedZoneName: `${rootDomain || 'example.com'}.`,
    publicHosts: hasDomains ? publicHosts : ['none'],
    publicUrl: hasDomains ? `https://${publicHosts[0]}` : 'none',
    adminHost: hasDomains ? adminHost : 'none',
    dnsRecords: hasDomains ? [...records(publicHosts, 'PublicDistribution'), ...records([adminHost], 'AdminDistribution')] : [],
    // The API uses bearer tokens, not cookies, so "*" is safe until the domain exists.
    corsOrigins: hasDomains ? [...[...publicHosts, adminHost].map((host) => `https://${host}`), ...devOrigins] : ['*'],
    interviewModel: INTERVIEW_MODEL,
    interviewFoundationModel: INTERVIEW_MODEL.replace(/^[a-z]+\./, ''),
    idTokenMinutes: 60,
    refreshTokenDays: isProd ? 30 : 1,
  };
}

module.exports = async ({ options }) => buildStageConfig((options && options.stage) || 'prod');
module.exports.buildStageConfig = buildStageConfig;
