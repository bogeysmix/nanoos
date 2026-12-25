#!/usr/bin/env bash
# What CircleCI runs when a pull request closes, merged or not: its preview is removed.
# The nightly sweep (scripts/ci-sweep-previews.sh) calls this too, once per leftover preview.
#
# By hand, from a computer:
#   AWS_PROFILE=bogeysmix PR_NUMBER=12 bash scripts/ci-teardown-preview.sh
#
# Uses only the AWS CLI. It deliberately does not use `serverless remove`, which would need
# the closed pull request's own code to delete a stack that is already deployed.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib/stage-stack.sh

PR_NUMBER="${PR_NUMBER:-}"; require_pr_number "$PR_NUMBER"
STAGE="pr-$PR_NUMBER"; require_preview_stage "$STAGE"
STACK="$(stack_name "$STAGE")"
started=$SECONDS

echo "==== Removing the preview for pull request #$PR_NUMBER ===="
echo "  Stage: $STAGE   Stack: $STACK   Region: $REGION"

# Nothing there is a normal outcome, not a failure: the pull request closed before its first
# deploy finished, the nightly sweep got here first, or the close event arrived twice.
status="$(stack_status "$STAGE")"
if [[ -z "$status" ]]; then
  echo "Nothing to remove: $STACK does not exist."
  exit 0
fi
echo "The stack is in $status."

if ! delete_preview_stack "$STAGE"; then
  echo "" >&2
  echo "$STACK was NOT removed, so this preview is still running and still costing money." >&2
  echo "Most likely a deploy of it was still running when the pull request closed. Re-run this" >&2
  echo "job once that has finished. Left alone, the nightly sweep removes it." >&2
  exit 1
fi

echo "==== The preview for #$PR_NUMBER is gone, in $((SECONDS - started))s ===="
