#!/usr/bin/env bash
# How the pipeline talks to GitHub: which repository, and one way to make a call.
# Two things use it: the pull request comment (scripts/lib/pr-comment.sh) and the nightly
# sweep, which asks which pull requests are still open.
#
# GITHUB_TOKEN is the identity. In CircleCI it is a project environment variable.
# Writing (the pull request comment) always needs it. Reading which pull requests are open needs
# it too, with one exception: a repository GitHub itself says is public may be read without one
# (open_pull_requests). An anonymous question about a private repository is answered "not found",
# which reads like "nothing is there", so the exception is only taken once GitHub has said "public".

# The owner/repo a git address names, in either form a checkout can leave.
github_repo_from_url() {
  local url="${1:-}" slug
  case "$url" in
    *github.com/*) slug="${url#*github.com/}" ;;
    *:*/*) slug="${url##*:}" ;; # git@github.com:owner/repo.git, or an SSH alias for it
    *) return 1 ;;
  esac
  slug="${slug%.git}"
  slug="${slug%/}"
  [[ "$slug" =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ ]] || return 1
  echo "$slug"
}

# The repository this checkout came from, unless GITHUB_REPO=<owner>/<repo> says otherwise.
github_repository() {
  local url
  if [[ -n "${GITHUB_REPO:-}" ]]; then
    echo "$GITHUB_REPO"
    return 0
  fi
  url="$(git config --get remote.origin.url 2>/dev/null)" || url=""
  if ! github_repo_from_url "$url"; then
    echo "Could not tell which GitHub repository to ask about (origin is '${url:-not set}')." >&2
    echo "Set GITHUB_REPO=<owner>/<repo> to say so directly." >&2
    return 1
  fi
}

# github_api <method> <url> [json file]. Prints GitHub's answer, including when it refuses,
# because the answer says why ("Bad credentials", "Not Found").
github_api() {
  local method="${1:-}" url="${2:-}" payload="${3:-}"
  if [[ -z "${GITHUB_TOKEN:-}" ]]; then
    echo "GITHUB_TOKEN is not set, so there is no identity to call GitHub as." >&2
    return 1
  fi
  if [[ -n "$payload" ]]; then
    curl --silent --show-error --fail-with-body --request "$method" \
      --header "Authorization: Bearer $GITHUB_TOKEN" \
      --header "Accept: application/vnd.github+json" \
      --header "X-GitHub-Api-Version: 2022-11-28" \
      --header "Content-Type: application/json" --data "@$payload" "$url"
  else
    curl --silent --show-error --fail-with-body --request "$method" \
      --header "Authorization: Bearer $GITHUB_TOKEN" \
      --header "Accept: application/vnd.github+json" \
      --header "X-GitHub-Api-Version: 2022-11-28" "$url"
  fi
}

# github_get_anonymously <url>: a read with no identity. Only for a repository GitHub has just
# said is public. GitHub allows 60 of these an hour from one address; a refusal fails the call.
github_get_anonymously() {
  curl --silent --show-error --fail-with-body --request GET \
    --header "Accept: application/vnd.github+json" \
    --header "X-GitHub-Api-Version: 2022-11-28" "$1"
}

# github_repo_is_public <owner/repo>: true only when GitHub says, to a caller with no identity,
# that this very repository exists and is not private. Anything else (not found, refused, an
# answer about another repository) is "no".
github_repo_is_public() {
  local body
  body="$(github_get_anonymously "https://api.github.com/repos/$1" 2>/dev/null)" || return 1
  python3 -c '
import json, sys
try:
    repo = json.load(sys.stdin)
except ValueError:
    raise SystemExit(1)
public = isinstance(repo, dict) and repo.get("private") is False
same = public and str(repo.get("full_name", "")).lower() == sys.argv[1].lower()
raise SystemExit(0 if same else 1)
' "$1" <<<"$body"
}

# open_pull_requests <owner/repo>: the number of every open pull request, one per line.
# Fails rather than answering short. The sweep deletes every preview whose pull request is
# not in this list, so half an answer here is an instruction to delete live previews.
# Without GITHUB_TOKEN it reads a public repository anonymously, and refuses any other.
open_pull_requests() {
  local repo="$1" page=1 body numbers count anonymous="" url
  if [[ -z "${GITHUB_TOKEN:-}" ]]; then
    if ! github_repo_is_public "$repo"; then
      echo "GITHUB_TOKEN is not set, and GitHub did not say that $repo is public." >&2
      echo "So there is nobody to ask which pull requests are open. Set GITHUB_TOKEN (README, \"One-time setup in CircleCI\")." >&2
      return 1
    fi
    echo "GITHUB_TOKEN is not set. $repo is public, so its open pull requests are read without one." >&2
    anonymous=yes
  fi
  while :; do
    url="https://api.github.com/repos/$repo/pulls?state=open&per_page=100&page=$page"
    if ! body="$(if [[ -n "$anonymous" ]]; then github_get_anonymously "$url"; else github_api GET "$url"; fi)"; then
      echo "GitHub would not say which pull requests are open in $repo:" >&2
      echo "  $body" >&2
      return 1
    fi
    if ! numbers="$(python3 -c '
import json, sys
pulls = json.load(sys.stdin)
if not isinstance(pulls, list):
    raise SystemExit("expected a list of pull requests, got: %.200s" % (pulls,))
for pull in pulls:
    print(int(pull["number"]))
' <<<"$body")"; then
      echo "Could not read GitHub's list of open pull requests for $repo." >&2
      return 1
    fi
    [[ -n "$numbers" ]] || break
    echo "$numbers"
    count="$(wc -l <<<"$numbers" | tr -d ' ')"
    [[ "$count" -eq 100 ]] || break
    page=$((page + 1))
    if [[ "$page" -gt 20 ]]; then
      echo "$repo reports more than 2000 open pull requests. Stopping rather than trusting a list that may be cut short." >&2
      return 1
    fi
  done
}
