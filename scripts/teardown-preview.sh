#!/usr/bin/env bash
# Remove a test copy made by hand with `npm run deploy -- pr-<number>`. Refuses to run against prod.
# Usage: AWS_PROFILE=bogeysmix bash scripts/teardown-preview.sh pr-<number>
# The pipeline never makes a copy and never runs this.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib/stage-stack.sh
STAGE="${1:-}"; require_preview_stage "$STAGE"
STACK="$(stack_name "$STAGE")"

status="$(stack_status "$STAGE")"
if [[ -z "$status" ]]; then
  echo "Nothing to remove: $STACK does not exist."
  exit 0
fi
echo "Removing $STACK, which is in $status."
if ! delete_preview_stack "$STAGE"; then
  echo "$STACK was NOT removed, so it is still running and still costing money." >&2
  echo "The stack's Events tab in the AWS console names the resource that refused." >&2
  exit 1
fi
echo "$STACK is gone."
