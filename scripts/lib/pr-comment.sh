#!/usr/bin/env bash
# The one comment a pull request carries about its preview. Needs scripts/lib/stage-stack.sh.
#
#   report_preview_comment building|ready|in-flight|failed     (reads PR_NUMBER and STAGE)
#
# There is exactly one comment per pull request and it is edited in place on every push,
# so nobody scrolls past stale links to find the live ones. It is found again by the hidden
# marker below, never by its wording.
#
# NOTHING HERE MAY FAIL A DEPLOY. If GitHub cannot be reached or there is no GITHUB_TOKEN,
# the preview still deploys; the pull request just goes without the comment.
PR_COMMENT_LIB_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$PR_COMMENT_LIB_DIR/github.sh"
source "$PR_COMMENT_LIB_DIR/preview-login.sh"

PREVIEW_COMMENT_MARKER='<!-- preview-environment -->'

preview_comment_job_link() {
  if [[ -n "${CIRCLE_BUILD_URL:-}" ]]; then
    printf '[the CircleCI job](%s)' "$CIRCLE_BUILD_URL"
  else
    printf 'the `deploy-preview` job on this pull request'
  fi
}

# The whole comment for one state. The addresses come from the deployed stack itself.
preview_comment_body() {
  local state="${1:-}" stage="${STAGE:-}" public admin
  echo "$PREVIEW_COMMENT_MARKER"
  case "$state" in
    building)
      printf '### Preview `%s` is building\n\n' "$stage"
      echo "A first build takes about fifteen minutes; later pushes are quicker. This comment is"
      echo "updated in place when it finishes, so wait for it to change before testing."
      ;;
    ready)
      public="$(stack_output "$stage" PublicUrl)" || return 1
      admin="$(stack_output "$stage" AdminUrl)" || return 1
      if [[ -z "$public" || "$public" == "None" || -z "$admin" || "$admin" == "None" ]]; then
        echo "Stack $(stack_name "$stage") did not report its web addresses." >&2
        return 1
      fi
      printf '### Preview `%s` is ready\n\n' "$stage"
      printf '| App | Address |\n| --- | --- |\n'
      printf '| Public site | %s |\n' "$public"
      printf '| Admin console | %s |\n\n' "$admin"
      if [[ -n "${PREVIEW_LOGIN_PASSWORD:-}" ]]; then
        # The password itself is never written here: a pull request can be read by more people than may sign in.
        printf '**Sign in as** `%s`, with the password kept in CircleCI as `PREVIEW_LOGIN_PASSWORD`.\n' "$PREVIEW_LOGIN_EMAIL"
        printf 'That sign-in is an admin of this preview only; it opens the admin console.\n\n'
      else
        printf '**No shared sign-in** for the admin console. The public site needs none.\n\n'
      fi
      echo "The preview has its"
      echo "own tables, starts empty, and is deleted with"
      echo "everything in it when this pull request closes. Pushing a commit redeploys it and"
      echo "updates this comment."
      ;;
    in-flight)
      printf '### Preview `%s` was already being deployed\n\n' "$stage"
      echo "This run did not redeploy the preview, because another deploy of it was still running."
      printf '**The branch is not broken.** Re-run %s once the other deploy has finished.\n' "$(preview_comment_job_link)"
      ;;
    failed)
      printf '### Preview `%s` failed to deploy\n\n' "$stage"
      printf 'There is no preview for this push. %s says what went wrong.\n\n' "$(preview_comment_job_link)"
      echo "Anything still at the preview addresses is from the last deploy that worked, not this"
      echo "push. Pushing again, or re-running the job, tries again."
      ;;
    *)
      echo "'$state' is not a state the preview comment knows." >&2
      return 1
      ;;
  esac
}

# The id of this pull request's existing preview comment, or nothing. Fails when GitHub
# could not be asked: posting on an unanswered question is how a second comment appears.
preview_comment_id() {
  local repo="$1" page=1 body found
  while [[ "$page" -le 20 ]]; do
    if ! body="$(github_api GET "https://api.github.com/repos/$repo/issues/$PR_NUMBER/comments?per_page=100&page=$page")"; then
      echo "GitHub would not list the comments on #$PR_NUMBER: $body" >&2
      return 1
    fi
    # Prints the comment id, or "more" when this page was full and unmarked, or nothing.
    if ! found="$(python3 -c '
import json, sys
comments = json.load(sys.stdin)
if not isinstance(comments, list):
    raise SystemExit("expected a list of comments, got: %.200s" % (comments,))
for comment in comments:
    if sys.argv[1] in (comment.get("body") or ""):
        print(int(comment["id"]))
        break
else:
    if len(comments) == 100:
        print("more")
' "$PREVIEW_COMMENT_MARKER" <<<"$body")"; then
      echo "Could not read GitHub's list of comments on #$PR_NUMBER." >&2
      return 1
    fi
    if [[ "$found" != "more" ]]; then
      echo "$found"
      return 0
    fi
    page=$((page + 1))
  done
  echo "#$PR_NUMBER has more than 2000 comments. Nothing was posted." >&2
  return 1
}

# Post or update the comment. Returns non-zero when it could not, so the caller can say so,
# but callers never fail a deploy on it.
report_preview_comment() {
  local state="${1:-}" repo id body payload result=0
  if [[ ! "${PR_NUMBER:-}" =~ ^[0-9]+$ ]]; then
    echo "'${PR_NUMBER:-}' is not a pull request number, so there is nothing to comment on." >&2
    return 1
  fi
  if [[ -z "${GITHUB_TOKEN:-}" ]]; then
    echo "No GITHUB_TOKEN, so pull request #$PR_NUMBER gets no preview comment from this run."
    return 0
  fi
  repo="$(github_repository)" || return 1
  # Composed first and only then sent, so a body that gave up half-way never replaces a good comment.
  if ! body="$(preview_comment_body "$state")"; then
    echo "Could not compose the '$state' comment for #$PR_NUMBER. The existing one is left alone." >&2
    return 1
  fi
  payload="$(mktemp)"
  if ! printf '%s\n' "$body" | python3 -c 'import json, sys; print(json.dumps({"body": sys.stdin.read()}))' >"$payload"; then
    rm -f "$payload"
    return 1
  fi
  if ! id="$(preview_comment_id "$repo")"; then
    rm -f "$payload"
    return 1
  fi
  if [[ -n "$id" ]]; then
    github_api PATCH "https://api.github.com/repos/$repo/issues/comments/$id" "$payload" >/dev/null || result=1
  else
    github_api POST "https://api.github.com/repos/$repo/issues/$PR_NUMBER/comments" "$payload" >/dev/null || result=1
  fi
  rm -f "$payload"
  if [[ "$result" -eq 0 ]]; then
    echo "Pull request #$PR_NUMBER's preview comment now says: $state."
  else
    echo "Could not update the preview comment on #$PR_NUMBER. The deploy itself is unaffected." >&2
  fi
  return "$result"
}
