#!/usr/bin/env bash
# Shared helpers. Resources are always read from the named stack, never by listing the account.
# Works in the old bash that ships with macOS (3.2) as well as on CircleCI.
REGION="us-east-1"
# This project lives in the "bogeysmix" AWS profile. Used unless you have chosen another
# profile, or keys are already set in the environment (as a CI job would have).
if [[ -z "${AWS_PROFILE:-}" && -z "${AWS_ACCESS_KEY_ID:-}" ]]; then
  export AWS_PROFILE="bogeysmix"
fi
# For the few AWS calls that take no --region, on a computer with a different default set.
# Both names, because the AWS CLI prefers AWS_REGION.
export AWS_DEFAULT_REGION="$REGION"
export AWS_REGION="$REGION"

PREVIEW_STAGE_PATTERN='^pr-[0-9]+$'

is_preview_stage() { [[ "${1:-}" =~ $PREVIEW_STAGE_PATTERN ]]; }

require_stage() {
  local stage="${1:-}"
  if [[ "$stage" != "prod" ]] && ! is_preview_stage "$stage"; then
    echo "Stage must be 'prod' or 'pr-<number>'. Got: '${stage}'" >&2
    exit 1
  fi
}

require_preview_stage() {
  if ! is_preview_stage "${1:-}"; then
    echo "Refusing: this command only runs against preview stages (pr-<number>)." >&2
    exit 1
  fi
}

# A pull request number, checked before it is turned into a stage name. Digits only.
require_pr_number() {
  if [[ ! "${1:-}" =~ ^[0-9]+$ ]]; then
    echo "PR_NUMBER must be a pull request number. Got: '${1:-}'" >&2
    echo "In CircleCI it comes from the pull request that started the run, so an empty" >&2
    echo "value means this run was not started by a pull request." >&2
    exit 1
  fi
}

stack_name() { echo "nanoos-$1"; }

stack_output() { # stack_output <stage> <OutputKey>
  aws cloudformation describe-stacks --region "$REGION" --stack-name "$(stack_name "$1")" \
    --query "Stacks[0].Outputs[?OutputKey=='$2'].OutputValue" --output text
}

# stack_status <stage>: the stack's CloudFormation status, or NOTHING when there is no stack.
# Fails when AWS could not be asked, so "could not read it" is never mistaken for "not there".
stack_status() {
  local answer complaint
  complaint="$(mktemp)"
  if answer="$(aws cloudformation describe-stacks --region "$REGION" --stack-name "$(stack_name "$1")" \
    --query 'Stacks[0].StackStatus' --output text 2>"$complaint")"; then
    rm -f "$complaint"
    echo "$answer"
    return 0
  fi
  answer="$(cat "$complaint")"
  rm -f "$complaint"
  if [[ "$answer" == *"does not exist"* ]]; then
    return 0
  fi
  echo "Could not read the status of stack $(stack_name "$1") in $REGION:" >&2
  echo "  $answer" >&2
  return 1
}

# Is the stack at rest in a state CloudFormation will deploy into?
stack_is_standing() {
  case "${1:-}" in
    CREATE_COMPLETE | UPDATE_COMPLETE | UPDATE_ROLLBACK_COMPLETE | IMPORT_COMPLETE | IMPORT_ROLLBACK_COMPLETE) return 0 ;;
  esac
  return 1
}

# The preview stage a stack name belongs to ("pr-12"), or failure if it is not one of ours.
# Whole name only: nanoos-prod and another project's "-pr-9" both fail.
preview_stage_of_stack() {
  local stage="${1#nanoos-}"
  is_preview_stage "$stage" && [[ "$1" == "$(stack_name "$stage")" ]] || return 1
  echo "$stage"
}

# stack_buckets <stage>: every S3 bucket the stack owns, one per line. Read from the stack
# rather than listed here, so a bucket added to serverless.yml later is found without an edit.
# The stack is split into nested stacks (serverless-plugin-split-stacks), so those are
# searched too. stacks-map.js keeps buckets in the main stack today; this does not rely on it.
stack_buckets() {
  local pending stack rows type physical
  pending="$(stack_name "$1")"
  while [[ -n "$pending" ]]; do
    stack="${pending%% *}"
    pending="${pending#"$stack"}"
    pending="${pending# }"
    rows="$(aws cloudformation list-stack-resources --region "$REGION" --stack-name "$stack" \
      --query "StackResourceSummaries[?ResourceStatus!='DELETE_COMPLETE'].[ResourceType,PhysicalResourceId]" \
      --output text)" || return 1
    while IFS=$'\t' read -r type physical; do
      [[ -n "$physical" && "$physical" != "None" ]] || continue
      case "$type" in
        AWS::S3::Bucket) echo "$physical" ;;
        AWS::CloudFormation::Stack) pending="${pending:+$pending }$physical" ;;
      esac
    done <<<"$rows"
  done
}

# delete_preview_stack <stage>: empty the preview's buckets, delete its stack, wait until gone.
# CloudFormation will not delete a bucket that still holds files, so they are emptied first.
# Checks the stage itself: handed "prod" this would empty production's buckets.
delete_preview_stack() {
  local stage="${1:-}" buckets bucket
  if ! is_preview_stage "$stage"; then
    echo "Refusing to delete '$stage': only preview stages (pr-<number>) can be removed." >&2
    return 1
  fi
  buckets="$(stack_buckets "$stage")" || return 1
  for bucket in $buckets; do
    echo "  emptying s3://$bucket"
    if ! aws s3 rm "s3://$bucket" --recursive --region "$REGION" >/dev/null; then
      # Already gone (an earlier delete attempt removed it) is fine. Still there is not.
      if aws s3api head-bucket --bucket "$bucket" --region "$REGION" 2>/dev/null; then
        echo "Could not empty s3://$bucket, so the stack cannot be deleted." >&2
        return 1
      fi
    fi
  done
  echo "  deleting stack $(stack_name "$stage") (CloudFront takes several quiet minutes)"
  aws cloudformation delete-stack --region "$REGION" --stack-name "$(stack_name "$stage")" || return 1
  aws cloudformation wait stack-delete-complete --region "$REGION" --stack-name "$(stack_name "$stage")"
}
