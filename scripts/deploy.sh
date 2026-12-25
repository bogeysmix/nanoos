#!/usr/bin/env bash
# Full deploy of one stage: backend stack, then the web apps built against it.
# Usage: npm run deploy -- <prod|pr-number>      for example: npm run deploy -- pr-1
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib/stage-stack.sh
STAGE="${1:-}"
if [[ -z "$STAGE" ]]; then
  echo "Name the stage to deploy: npm run deploy -- pr-1   (or: npm run deploy -- prod)" >&2
  exit 1
fi
require_stage "$STAGE"

bash scripts/package-lambdas.sh
npx serverless deploy --stage "$STAGE" --region "$REGION"
bash scripts/build-apps.sh "$STAGE"
bash scripts/deploy-web.sh "$STAGE"
