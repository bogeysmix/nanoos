#!/usr/bin/env bash
# Build both web apps against one stage's stack. Usage: scripts/build-apps.sh <stage>
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib/stage-stack.sh
STAGE="${1:-}"; require_stage "$STAGE"

export VITE_API_URL="$(stack_output "$STAGE" ApiUrl)"
export VITE_STAGE="$STAGE"
POOL="$(stack_output "$STAGE" UserPoolId)"
CLIENT="$(stack_output "$STAGE" UserPoolClientId)"

for value in "$VITE_API_URL" "$POOL" "$CLIENT"; do
  if [[ -z "$value" || "$value" == "None" ]]; then
    echo "Stack $(stack_name "$STAGE") did not report its API and sign-in pool. Deploy the stack first." >&2; exit 1
  fi
done

# The public site has no sign-in, so it is told nothing about one.
npm run build -w public-app
VITE_AUTH_MODE="cognito" VITE_COGNITO_USER_POOL_ID="$POOL" VITE_COGNITO_CLIENT_ID="$CLIENT" npm run build -w admin-app
