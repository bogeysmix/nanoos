#!/usr/bin/env bash
# What CircleCI runs when main changes: ship production.
# The job runs the tests first, in the same checkout, and only reaches this if they pass.
#
# By hand, from a computer (the same thing the pipeline does):
#   AWS_PROFILE=bogeysmix bash scripts/ci-deploy-production.sh
#
# IT NEVER CREATES PRODUCTION. Launching production for the first time is a decision, made
# by hand with `npm run deploy -- prod` (README, "Deploy (first time)"). Until that has
# happened this script ships nothing and exits 78, which the pipeline treats as "nothing to
# do" rather than as a failed deploy.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib/stage-stack.sh

EX_NOT_LAUNCHED=78
STAGE="${STAGE:-prod}"
if [[ "$STAGE" != "prod" ]]; then
  echo "This script only ships production. Any other stage is deployed by hand: npm run deploy -- pr-<number>." >&2
  exit 1
fi
STACK="$(stack_name prod)"
started=$SECONDS

echo "==== Production deploy ===="
echo "  Stack: $STACK   Region: $REGION"

status="$(stack_status prod)"
if [[ -z "$status" ]]; then
  echo ""
  echo "Production has not been launched yet ($STACK does not exist), so nothing was deployed."
  echo "The first production deploy is done by hand, once it has been approved:"
  echo "  npm run deploy -- prod"
  echo "After that, every merge into main ships here automatically."
  exit "$EX_NOT_LAUNCHED"
fi
if ! stack_is_standing "$status"; then
  # Production is never deleted to get out of a bad state.
  echo "$STACK is in $status, so it cannot be deployed into right now." >&2
  case "$status" in
    *_IN_PROGRESS) echo "Another deploy is still running. Re-run this job once it has finished." >&2 ;;
    *) echo "Production needs a person to look at it: open the stack's Events tab in the AWS console." >&2 ;;
  esac
  exit 1
fi

echo ""
echo "---- The key for feature requests ----"
bash scripts/store-github-token.sh prod

echo ""
echo "---- Backend stack and both web apps ----"
bash scripts/deploy.sh prod

echo ""
echo "==== Production is deployed, in $((SECONDS - started))s ===="
echo "  Public site:    $(stack_output prod PublicUrl)"
echo "  Admin console: $(stack_output prod AdminUrl)"
