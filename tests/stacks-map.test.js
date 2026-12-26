'use strict';
// The rules that decide what may leave the main stack (stacks-map.js), the split-stacks
// settings in serverless.yml, and the small plugin that gives nested stacks their address.
// None of this needs AWS.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const stacksMap = require('../stacks-map.js');
const { nestedStacksToFix, pointNestedStacksAt } = require('../plugins/split-stacks-deployment-bucket.js');

const yml = fs.readFileSync(path.join(__dirname, '..', 'serverless.yml'), 'utf8');
const declaredTypes = [...new Set([...yml.matchAll(/^\s+Type:\s*(AWS::[A-Za-z0-9:]+)\s*$/gm)].map((m) => m[1]))];

// ---------- stacks-map.js ----------
test('anything that holds data, or that the deploy scripts look up, can never move', () => {
  const written = ['AWS::DynamoDB::Table', 'AWS::Cognito::UserPool', 'AWS::Cognito::UserPoolClient',
    'AWS::S3::Bucket', 'AWS::CloudFront::Distribution',
    'AWS::Route53::RecordSetGroup'];
  for (const type of written) {
    assert.ok(declaredTypes.includes(type), `${type} is no longer in serverless.yml; update this list`);
  }
  // Serverless adds the API itself, and a rule for any scheduled function added later.
  for (const type of [...written, 'AWS::ApiGatewayV2::Api', 'AWS::ApiGatewayV2::Stage', 'AWS::Events::Rule']) {
    assert.strictEqual(stacksMap({ Type: type }, 'Anything'), false, `${type} must stay in the main stack`);
    assert.ok(!stacksMap.MOVABLE_TYPES.includes(type), `${type} must not be listed as movable`);
  }
});

test('every resource type written in serverless.yml has been decided on purpose', () => {
  // A new kind of resource stays in the main stack until someone adds it to MOVABLE_TYPES.
  assert.ok(declaredTypes.length >= 8, 'expected to find the resource types in serverless.yml');
  for (const type of declaredTypes) {
    const answer = stacksMap({ Type: type }, 'SomethingNew');
    assert.strictEqual(answer, stacksMap.MOVABLE_TYPES.includes(type) ? undefined : false, type);
  }
});

test('a table is not dragged along by a function whose name it starts with', () => {
  // The plugin matches a function's resources by the start of their name: a function called
  // `users` would otherwise claim UsersTable.
  assert.strictEqual(stacksMap({ Type: 'AWS::DynamoDB::Table' }, 'UsersTable'), false);
  assert.strictEqual(stacksMap({ Type: 'AWS::Lambda::Function' }, 'UsersLambdaFunction'), undefined);
});

test('the sign-in triggers and everything named after them stay in the main stack', () => {
  for (const [type, logicalId] of [
    ['AWS::Lambda::Function', 'PreTokenLambdaFunction'],
    ['AWS::Logs::LogGroup', 'PreTokenLogGroup'],
    ['AWS::Lambda::Version', 'PreTokenLambdaVersionAbC123'],
    ['AWS::Lambda::Permission', 'PreTokenInvokePermission'],
  ]) {
    assert.strictEqual(stacksMap({ Type: type }, logicalId), false, logicalId);
  }
});

test('the triggers this file protects are the ones the user pool really calls', () => {
  // Every trigger under the pool's LambdaConfig.
  const config = yml.match(/^ {8}LambdaConfig:\n((?: {10}.*\n)+)/m)[1];
  const triggers = [...config.matchAll(/!GetAtt\s+(\w+)\.Arn/g)].map((m) => m[1]);
  assert.deepStrictEqual(triggers, ['PreTokenLambdaFunction'],
    'expected the user pool to name its trigger in serverless.yml');
  const isProtected = (name) => stacksMap.SIGN_IN_TRIGGER_PREFIXES.some((prefix) => name.startsWith(prefix));
  for (const trigger of triggers) assert.ok(isProtected(trigger), `${trigger} is a sign-in trigger but stacks-map.js does not protect it`);
  const permissions = [...yml.matchAll(/^\s{4}(\w+):\s*\n\s+Type:\s*AWS::Lambda::Permission/gm)].map((m) => m[1]);
  assert.strictEqual(permissions.filter(isProtected).length, triggers.length, 'expected one permission per trigger');
  for (const permission of permissions) { // the others let CloudFront call the public API
    assert.strictEqual(stacksMap({ Type: 'AWS::Lambda::Permission' }, permission), false, `${permission} must stay in the main stack`);
  }
});

test('every function with a schedule stays in the main stack, next to its schedule rules', () => {
  const functions = yml.match(/^functions:\n([\s\S]*?)^resources:/m)[1].split(/^ {2}(?=\w+:\s*$)/m);
  const scheduled = functions.filter((text) => /- schedule:/.test(text)).map((text) => text.match(/^(\w+):/)[1]);
  assert.deepStrictEqual(scheduled, ['ingest', 'photos']);
  for (const name of scheduled) {
    const logicalId = `${name[0].toUpperCase()}${name.slice(1)}`;
    for (const [type, suffix] of [['AWS::Lambda::Function', 'LambdaFunction'],
      ['AWS::Lambda::Permission', 'LambdaPermissionEventsRuleSchedule1'], ['AWS::Logs::LogGroup', 'LogGroup']]) {
      assert.strictEqual(stacksMap({ Type: type }, logicalId + suffix), false, logicalId + suffix);
    }
  }
});

test('the API functions and their helpers are left to the plugin', () => {
  for (const [type, logicalId] of [
    ['AWS::Lambda::Function', 'PublicApiLambdaFunction'],
    ['AWS::Logs::LogGroup', 'AdminApiLogGroup'],
    ['AWS::Lambda::Permission', 'AdminApiLambdaPermissionHttpApi'],
    ['AWS::S3::BucketPolicy', 'PublicBucketPolicy'],
  ]) {
    assert.strictEqual(stacksMap({ Type: type }, logicalId), undefined, logicalId);
  }
});

test('nothing is ever forced to move', () => {
  // `force: true` moves a resource that is already deployed. For a function with a fixed
  // name that fails with "already exists"; for anything with data it is data loss.
  const source = fs.readFileSync(path.join(__dirname, '..', 'stacks-map.js'), 'utf8');
  const code = source.split('\n').filter((line) => !line.trim().startsWith('//')).join('\n');
  assert.ok(!/force/.test(code), 'stacks-map.js must not return force');
});

// ---------- serverless.yml ----------
test('serverless.yml loads the plugin, then the helper that must follow it', () => {
  const plugins = yml.match(/^plugins:\n((?:[ \t]+.*\n)+)/m)[1].split('\n')
    .map((line) => line.trim()).filter((line) => line.startsWith('- ')).map((line) => line.slice(2));
  const split = plugins.indexOf('serverless-plugin-split-stacks');
  const helper = plugins.indexOf('./plugins/split-stacks-deployment-bucket.js');
  assert.ok(split >= 0, 'serverless-plugin-split-stacks is not in the plugins list');
  assert.ok(helper > split, 'the deployment-bucket helper must be listed after serverless-plugin-split-stacks');
});

test('the split-stacks settings stay as decided', () => {
  const block = yml.match(/^  splitStacks:\n((?:    .*\n)+)/m)[1];
  const settings = Object.fromEntries(block.trim().split('\n').map((line) => line.trim().split(/:\s*/)));
  assert.deepStrictEqual(settings, { perType: 'true', perGroupFunction: 'true', nestedStackCount: '20', perFunction: 'false' });
});

// ---------- plugins/split-stacks-deployment-bucket.js ----------
function rootWithNestedStack() {
  return {
    Resources: {
      UsersTable: { Type: 'AWS::DynamoDB::Table', Properties: {} },
      PermissionsNestedStack: {
        Type: 'AWS::CloudFormation::Stack',
        Properties: {
          Parameters: { HttpApiParameter: { Ref: 'HttpApi' } },
          TemplateURL: { 'Fn::Join': ['/', ['https://s3.us-east-1.amazonaws.com', { Ref: 'ServerlessDeploymentBucket' }, 'serverless/x', 'nested.json']] },
        },
      },
    },
  };
}

test('a nested stack is pointed at the real deployment bucket', () => {
  const template = rootWithNestedStack();
  assert.deepStrictEqual(pointNestedStacksAt(template, 'the-real-bucket'), ['PermissionsNestedStack']);
  const properties = template.Resources.PermissionsNestedStack.Properties;
  assert.deepStrictEqual(properties.TemplateURL,
    { 'Fn::Join': ['/', ['https://s3.us-east-1.amazonaws.com', 'the-real-bucket', 'serverless/x', 'nested.json']] });
  assert.deepStrictEqual(properties.Parameters, { HttpApiParameter: { Ref: 'HttpApi' } }, 'nothing else is touched');
  assert.deepStrictEqual(nestedStacksToFix(template), [], 'nothing is left to fix');
});

test('a stack that owns its deployment bucket is left exactly as it is', () => {
  const template = rootWithNestedStack();
  template.Resources.ServerlessDeploymentBucket = { Type: 'AWS::S3::Bucket' };
  const before = JSON.stringify(template);
  assert.deepStrictEqual(pointNestedStacksAt(template, 'the-real-bucket'), []);
  assert.strictEqual(JSON.stringify(template), before);
});

test('a template with no nested stacks needs nothing', () => {
  assert.deepStrictEqual(nestedStacksToFix({ Resources: { UsersTable: { Type: 'AWS::DynamoDB::Table' } } }), []);
  assert.deepStrictEqual(nestedStacksToFix({}), []);
});
