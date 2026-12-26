#!/usr/bin/env bash
# Copies GITHUB_TOKEN from the environment into AWS (Parameter Store, encrypted), where the console's API reads it to send
# feature requests to GitHub (handlers/feature_requests.py). The pipeline runs it before each production deploy.
#
# THE TOKEN IS NEVER PRINTED, and never given on a command line, where other programs could see it. So when AWS refuses,
# only the name of the problem is shown. The site matters more than this page: whatever happens here, the deploy goes on.
set -uo pipefail
cd "$(dirname "$0")/.."
source scripts/lib/stage-stack.sh
STAGE="${1:-}"
require_stage "$STAGE"

if [[ -z "${GITHUB_TOKEN:-}" ]]; then
  echo "GITHUB_TOKEN is not set, so the stored one, if there is one, stays as it is."
  exit 0
fi
# A file only this user can read, gone when the script ends. (The AWS command cannot read this from a pipe.)
request="$(mktemp)"
trap 'rm -f "$request"' EXIT
NAME="/nanoos/$STAGE/github-token" python3 -c '
import json, os
print(json.dumps({"Name": os.environ["NAME"], "Type": "SecureString", "Overwrite": True, "Value": os.environ["GITHUB_TOKEN"].strip()}))
' >"$request"
if said="$(aws ssm put-parameter --region "$REGION" --cli-input-json "file://$request" 2>&1)"; then
  echo "Stored."
else
  problem="$(grep -oE '\([A-Za-z]+\)' <<<"$said" | head -1)"
  echo "WARNING: the token could not be stored ${problem:-(unknown problem)}. Feature requests keep using the last one, if there is one."
fi
exit 0
