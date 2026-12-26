'use strict';

// Local Serverless plugin. Tells each nested stack where its template really is.
//
// serverless-plugin-split-stacks uploads every nested stack's template to the deployment
// bucket, then gives the main stack an address for each one. It writes that address as
// "the bucket named in serverless.yml", or failing that, a reference to a resource called
// ServerlessDeploymentBucket that Serverless v3 used to put in every stack.
//
// A project on Serverless v3 with a named bucket gets the first form. This project is
// on Serverless v4, which keeps deployments in one bucket shared by the whole AWS account
// and puts no bucket in the stack. The reference then points at nothing: `serverless
// package` succeeds and CloudFormation rejects the deploy with
//   "Unresolved resource dependencies [ServerlessDeploymentBucket]".
//
// This asks Serverless which bucket it is deploying to (the same question the split-stacks
// plugin asks when it uploads the templates, so the two always agree) and writes that name
// in place of the dangling reference.
//
// It MUST be listed AFTER serverless-plugin-split-stacks in serverless.yml: both act on the
// same step, in the order listed, and the nested stacks do not exist until that plugin has run.

const DANGLING = 'ServerlessDeploymentBucket';

function isDanglingReference(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === 1 && value.Ref === DANGLING;
}

function replaceReference(value, bucketName) {
  if (isDanglingReference(value)) return bucketName;
  if (Array.isArray(value)) return value.map((item) => replaceReference(item, bucketName));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replaceReference(item, bucketName)]));
  }
  return value;
}

function mentionsTheReference(value) {
  if (isDanglingReference(value)) return true;
  if (Array.isArray(value)) return value.some(mentionsTheReference);
  if (value && typeof value === 'object') return Object.values(value).some(mentionsTheReference);
  return false;
}

// The nested stacks in `template` whose address needs filling in. None when the stack owns
// a ServerlessDeploymentBucket itself, because then the reference is a real one.
function nestedStacksToFix(template) {
  const resources = (template && template.Resources) || {};
  if (resources[DANGLING]) return [];
  return Object.keys(resources).filter((logicalId) => {
    const resource = resources[logicalId];
    return resource.Type === 'AWS::CloudFormation::Stack'
      && mentionsTheReference((resource.Properties || {}).TemplateURL);
  });
}

function pointNestedStacksAt(template, bucketName) {
  const fixed = nestedStacksToFix(template);
  for (const logicalId of fixed) {
    const properties = template.Resources[logicalId].Properties;
    properties.TemplateURL = replaceReference(properties.TemplateURL, bucketName);
  }
  return fixed;
}

class SplitStacksDeploymentBucket {
  constructor(serverless) {
    this.serverless = serverless;
    this.provider = serverless.getProvider('aws');
    this.hooks = {
      'after:aws:package:finalize:mergeCustomProviderResources': () => this.run(),
    };
  }

  async run() {
    const template = this.serverless.service.provider.compiledCloudFormationTemplate;
    if (nestedStacksToFix(template).length === 0) return;
    const bucketName = await this.provider.getServerlessDeploymentBucketName();
    if (typeof bucketName !== 'string' || bucketName === '') {
      throw new Error('split-stacks-deployment-bucket: Serverless did not say which bucket it deploys to, '
        + 'so the nested stacks cannot be given an address.');
    }
    pointNestedStacksAt(template, bucketName);
  }
}

module.exports = SplitStacksDeploymentBucket;
module.exports.nestedStacksToFix = nestedStacksToFix;
module.exports.pointNestedStacksAt = pointNestedStacksAt;
