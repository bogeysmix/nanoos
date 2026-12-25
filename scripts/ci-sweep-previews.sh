#!/usr/bin/env bash
# The nightly sweep: remove every preview whose pull request is no longer open.
#
# Closing a pull request removes its preview straight away. This is the backstop for the
# times that did not happen: a pull request closed mid-deploy, a failed teardown job, a
# pipeline that never fired. Nothing is removed for being old or idle. The only question
# asked about a preview is whether its pull request is still open.
#
# By hand, from a computer:
#   AWS_PROFILE=bogeysmix GITHUB_TOKEN=ghp_... bash scripts/ci-sweep-previews.sh
#
# A preview made by hand (npm run deploy -- pr-<n>) with no open pull request of that number
# counts as a leftover and is removed too.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib/stage-stack.sh
source scripts/lib/github.sh
started=$SECONDS

echo "==== Preview sweep ($REGION) ===="

# ---- Which pull requests are open ----
# First, and fatal if it fails. "GitHub did not answer" looks exactly like "no pull request
# is open", and acting on that would delete every preview in the account.
repo="$(github_repository)"
if ! open="$(open_pull_requests "$repo")"; then
  echo "" >&2
  echo "The sweep removed nothing, because it could not find out which pull requests are open." >&2
  exit 1
fi
open="$(echo $open)" # one line, single spaces
echo "Open pull requests in $repo: ${open:-none}"

# ---- Which previews exist ----
if ! stacks="$(aws cloudformation list-stacks --region "$REGION" \
  --query "StackSummaries[?StackStatus!='DELETE_COMPLETE'].[StackName]" --output text)"; then
  echo "Could not list the CloudFormation stacks, so the sweep removed nothing." >&2
  exit 1
fi

standing=0
orphans=""
for stack in $stacks; do
  stage="$(preview_stage_of_stack "$stack")" || continue
  standing=$((standing + 1))
  # Whole numbers only: pull request 1 being open must not protect pr-11, or the reverse.
  case " $open " in
    *" ${stage#pr-} "*) ;;
    *) orphans="$orphans $stage" ;;
  esac
done
echo "Previews standing: $standing. Leftovers (pull request not open):${orphans:- none}"

# ---- Remove the leftovers, each through the same script a closed pull request runs ----
removed=""
failed=""
for stage in $orphans; do
  echo ""
  if PR_NUMBER="${stage#pr-}" bash scripts/ci-teardown-preview.sh; then
    removed="$removed $stage"
  else
    # One preview refusing to go is no reason to leave the others, or to report success.
    failed="$failed $stage"
  fi
done

echo ""
echo "==== Preview sweep done in $((SECONDS - started))s ===="
echo "  Removed:${removed:- none}"
echo "  Failed: ${failed:- none}"
if [[ -n "$failed" ]]; then
  echo "What failed is still running. Tomorrow's sweep tries again; if it fails twice, look at the stack's Events tab." >&2
  exit 1
fi
