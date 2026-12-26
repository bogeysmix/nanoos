'use strict';
// The stage switch. Everything that differs between `prod` and `pr-<n>` is decided here
// and nowhere else. serverless.yml reads the result as ${self:custom.stageConfig.*}.

const { redirectTo } = require('./edge-redirect.js');

const SERVICE = 'nanoos';
const REGION = 'us-east-1';

// Production only: the public site is at this domain (www. redirects to it) and the console at admin. in front of
// it. A test copy (pr-<n>) runs on its own *.cloudfront.net addresses, and so would production with this empty.
// The domain needs its hosted zone and certificate first: README, "The domain".
const ROOT_DOMAIN = 'pnwocean.org';

// The one model the interviewer may ask (handlers/interviews.py): an Amazon Bedrock inference profile. "us." keeps
// every request inside the United States. A model the account has never used has to be used once by somebody who
// may subscribe to it, and some also need data retention turned on, before a Lambda can: README, "The interview".
const INTERVIEW_MODEL = 'us.anthropic.claude-sonnet-5';

// The models that can be chosen in the data workspace (handlers/analyst_model.py). The first is the usual one. A model
// goes on this list only when the account can already use it: README, "The data workspace". `thinking` is how it is
// asked to think.
const ANALYST_MODELS = [
  { id: 'us.anthropic.claude-sonnet-5', label: 'Claude Sonnet 5', note: 'quick and capable', thinking: 'adaptive' },
  { id: 'us.anthropic.claude-opus-5', label: 'Claude Opus 5', note: 'most thorough, slower', thinking: 'adaptive' },
  { id: 'us.anthropic.claude-haiku-4-5-20251001-v1:0', label: 'Claude Haiku 4.5', note: 'fastest, for simple questions', thinking: 'budget' },
];
const profileArn = (id) => ({ 'Fn::Sub': `arn:aws:bedrock:\${AWS::Region}:\${AWS::AccountId}:inference-profile/${id}` });

// Where the console sends feature requests, as issues (handlers/feature_requests.py). The token in GITHUB_TOKEN has to
// be allowed to read and write issues there: README, "Feature requests".
const REQUESTS_REPO = 'bogeysmix/nanoos';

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
  const { rootDomain = ROOT_DOMAIN } = settings;
  const hasDomains = Boolean(isProd && rootDomain);
  const publicHosts = [rootDomain, `www.${rootDomain}`];
  const adminHost = `admin.${rootDomain}`;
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
    // Route 53 looks the hosted zone up by this name (note the trailing dot).
    hostedZoneName: `${rootDomain || 'example.com'}.`,
    publicHosts: hasDomains ? publicHosts : ['none'],
    publicUrl: hasDomains ? `https://${publicHosts[0]}` : 'none',
    adminHost: hasDomains ? adminHost : 'none',
    publicRedirect: redirectTo(hasDomains && publicHosts[0], { app: true }),
    adminRedirect: redirectTo(adminHost),
    dnsRecords: hasDomains ? [...records(publicHosts, 'PublicDistribution'), ...records([adminHost], 'AdminDistribution')] : [],
    // The API uses bearer tokens, not cookies, so "*" is safe where there is no domain.
    corsOrigins: hasDomains ? [...[...publicHosts, adminHost].map((host) => `https://${host}`), ...devOrigins] : ['*'],
    interviewModel: INTERVIEW_MODEL,
    interviewFoundationModel: INTERVIEW_MODEL.replace(/^[a-z]+\./, ''),
    analystModels: JSON.stringify(ANALYST_MODELS),
    analystProfiles: ANALYST_MODELS.map((model) => profileArn(model.id)),
    analystFoundationModels: ANALYST_MODELS.map((model) => `arn:aws:bedrock:*::foundation-model/${model.id.replace(/^[a-z]+\./, '')}`),
    requestsRepo: REQUESTS_REPO,
    idTokenMinutes: 60,
    refreshTokenDays: isProd ? 30 : 1,
  };
}

module.exports = async ({ options }) => buildStageConfig((options && options.stage) || 'prod');
module.exports.buildStageConfig = buildStageConfig;
