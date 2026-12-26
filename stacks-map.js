'use strict';
// Which resources may leave the main stack, for serverless-plugin-split-stacks.
//
// CloudFormation allows 500 resources in one stack. The plugin keeps the main ("root")
// stack small by moving groups of resources into nested stacks: each Lambda function with
// its log group, the function versions, the invoke permissions and the bucket policies.
// The settings are in serverless.yml under custom.splitStacks.
//
// The plugin asks this file about every resource before applying its own rules:
//   return false      -> the resource stays in the root stack, whatever the other rules say
//   return undefined  -> the plugin's own rules decide
//
// Four rules, all about staying safe rather than about saving space.
//
// 1. ONLY THE TYPES LISTED BELOW MAY MOVE. Everything else stays in the root stack.
//    The plugin matches a function's resources by the START of their name, so without this
//    a new function called `users` would take `UsersTable` with it into a nested stack.
//    A table, user pool or bucket cannot simply move: CloudFormation has to delete it from
//    one stack and create it in the other, and for anything that holds data that is data
//    loss, or a failed deploy because the name is still taken.
//    The deploy scripts also read the tables and buckets from the root stack by name.
//
// 2. THE SIGN-IN TRIGGERS STAY IN THE ROOT STACK, next to the user pool that calls them.
//    The pool points at the pre-token function, and the API functions point at the pool. If a trigger shared a nested stack with an API function, that stack
//    and the root stack would each need the other first. `serverless package` accepts that
//    and CloudFormation then refuses the deploy ("circular dependency"). Which nested stack
//    a function lands in depends on its name, so this would appear by chance when a function
//    is added. Keeping the triggers in the root stack makes it impossible.
//
// Never return `force: true` from here. It moves a resource that is already deployed, which
// for anything with a fixed name (every function in this project) fails with "already exists".
// A resource that is already deployed stays where it is; only new ones are placed.

// Stateless types. Losing and recreating one of these loses nothing.
const MOVABLE_TYPES = [
  'AWS::Lambda::Function',
  'AWS::Lambda::Version',
  'AWS::Lambda::Permission',
  'AWS::Logs::LogGroup',
  'AWS::Logs::MetricFilter',
  'AWS::Logs::SubscriptionFilter',
  'AWS::CloudWatch::Alarm',
  'AWS::S3::BucketPolicy',
  'AWS::SNS::Subscription',
  'AWS::SNS::TopicPolicy',
  'AWS::SQS::QueuePolicy',
];

// Serverless names a function's resources after the function: preToken -> PreTokenLambdaFunction,
// PreTokenLogGroup, PreTokenLambdaVersion... The permissions in serverless.yml follow suit.
const SIGN_IN_TRIGGER_PREFIXES = ['PreToken'];

// 3. THE SCHEDULED FUNCTIONS STAY IN THE ROOT STACK, for the same reason. Their schedule rules are in
//    the root stack and point at a function, and the function's permission points back at the rules. If a
//    function and its permission shared a nested stack, the two stacks would each need the other first.
const SCHEDULED_PREFIXES = ['Ingest', 'Photos'];

// 4. WHAT LETS CLOUDFRONT CALL THE PUBLIC API STAYS IN THE ROOT STACK. The distribution points at the function's
//    address and these permissions point back at the distribution. Next to the function, in its nested stack, that
//    stack and the root stack would each need the other first.
const EDGE_PREFIXES = ['EdgeMayCall'];

module.exports = (resource, logicalId) => {
  if (!MOVABLE_TYPES.includes(resource.Type)) return false;
  if ([...SIGN_IN_TRIGGER_PREFIXES, ...SCHEDULED_PREFIXES, ...EDGE_PREFIXES].some((prefix) => logicalId.startsWith(prefix))) return false;
  return undefined;
};

module.exports.MOVABLE_TYPES = MOVABLE_TYPES;
module.exports.SIGN_IN_TRIGGER_PREFIXES = SIGN_IN_TRIGGER_PREFIXES;
module.exports.SCHEDULED_PREFIXES = SCHEDULED_PREFIXES;
