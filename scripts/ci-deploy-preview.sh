#!/usr/bin/env bash
# What CircleCI runs for every open pull request: build that pull request's preview, or
# update it. The pull request number is the only input and the whole of a preview's identity:
# stage pr-<number>, stack nanoos-pr-<number>, web addresses of its own.
#
# By hand, from a computer:
#   AWS_PROFILE=bogeysmix PR_NUMBER=12 bash scripts/ci-deploy-preview.sh
#
# On top of scripts/deploy.sh it does four things only a pipeline needs:
#   1. works the stage out from the pull request number
#   2. deals with whatever the last run left behind before starting
#   3. creates the shared reviewer sign-in
#   4. keeps one comment on the pull request up to date (building, ready, failed)
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib/stage-stack.sh
source scripts/lib/pr-comment.sh

# "Another deploy of this preview was already running." Its own exit code, because it is the
# one failure that does not mean the branch is broken: re-running the job is the fix.
EX_IN_FLIGHT=75

PR_NUMBER="${PR_NUMBER:-}"; require_pr_number "$PR_NUMBER"
STAGE="pr-$PR_NUMBER"; require_preview_stage "$STAGE"
STACK="$(stack_name "$STAGE")"
started=$SECONDS

# One place decides what the pull request is told, from the exit code, so no way of stopping
# can leave the comment saying "building" for ever.
deploy_log=""
report_on_exit() {
  local code=$?
  [[ -n "$deploy_log" ]] && rm -f "$deploy_log"
  case "$code" in
    0) report_preview_comment ready || true ;;
    "$EX_IN_FLIGHT") report_preview_comment in-flight || true ;;
    *) report_preview_comment failed || true ;;
  esac
  exit "$code"
}
trap report_on_exit EXIT
# A cancelled or timed-out job must count as a failure, not as whatever ran last.
trap 'exit 143' TERM
trap 'exit 130' INT

report_preview_comment building || true

echo "==== Preview for pull request #$PR_NUMBER ===="
echo "  Stage: $STAGE   Stack: $STACK   Region: $REGION"
echo ""

in_flight() {
  echo "" >&2
  echo "A deploy of $STACK is already running ($1)." >&2
  echo "Your branch is not broken. CloudFormation will not take a second deploy of the same" >&2
  echo "stack, so this run stops here. Re-run this job once the other deploy has finished." >&2
  exit "$EX_IN_FLIGHT"
}

# ---- What the last run left behind ----
status="$(stack_status "$STAGE")"
if [[ -z "$status" ]]; then
  echo "No stack yet: this is a first build."
elif stack_is_standing "$status"; then
  echo "$status: updating the existing preview, so links already shared keep working."
else
  case "$status" in
    # CloudFormation cannot update a stack in any of these states. A preview is disposable,
    # so remove it and build again rather than failing every run from now on.
    REVIEW_IN_PROGRESS | ROLLBACK_COMPLETE | ROLLBACK_FAILED | CREATE_FAILED | DELETE_FAILED | UPDATE_ROLLBACK_FAILED)
      echo "$status: CloudFormation cannot update a stack in this state. Removing it to rebuild."
      if ! delete_preview_stack "$STAGE"; then
        echo "$STACK could not be deleted, so this preview cannot be rebuilt." >&2
        echo "The stack's Events tab in the AWS console names the resource that refused." >&2
        exit 1
      fi
      echo "Removed."
      ;;
    *_IN_PROGRESS) in_flight "$status" ;;
    *)
      echo "$STACK is in $status, which this script has no rule for. Look at the stack before deploying over it." >&2
      exit 1
      ;;
  esac
fi

# ---- The preview itself: backend stack, then both web apps ----
echo ""
deploy_log="$(mktemp)"
set +e
bash scripts/deploy.sh "$STAGE" 2>&1 | tee "$deploy_log"
deploy_status=${PIPESTATUS[0]}
set -e

if [[ "$deploy_status" -ne 0 ]]; then
  # Two runs can both find the stack idle and then collide. Tell that apart from a real failure.
  collided=""
  if grep -qE 'is in [A-Z_]+ state and can ?not be updated|AlreadyExistsException|ConcurrentUpdate' "$deploy_log"; then
    collided="CloudFormation refused this deploy"
  fi
  after="$(stack_status "$STAGE")" || after=""
  case "$after" in *_IN_PROGRESS) collided="$after" ;; esac
  [[ -n "$collided" ]] && in_flight "$collided"

  echo "" >&2
  echo "The preview deploy failed${after:+ and left $STACK in $after}." >&2
  echo "No other deploy was running, so this is the branch or the deploy itself. See the output above." >&2
  [[ "$deploy_status" -eq "$EX_IN_FLIGHT" ]] && deploy_status=1
  exit "$deploy_status"
fi

# ---- The sign-in a reviewer uses ----
echo ""
bash scripts/seed-preview-login.sh "$STAGE"

echo ""
echo "==== Preview for #$PR_NUMBER is up, in $((SECONDS - started))s ===="
echo "  Public site:      $(stack_output "$STAGE" PublicUrl)"
echo "  Admin console:   $(stack_output "$STAGE" AdminUrl)"
if [[ -n "${PREVIEW_LOGIN_PASSWORD:-}" ]]; then
  echo "  Sign in as:      $PREVIEW_LOGIN_EMAIL (the password is PREVIEW_LOGIN_PASSWORD, kept in CircleCI)"
else
  echo "  Sign in:         none for the admin console (PREVIEW_LOGIN_PASSWORD is not set)"
fi
