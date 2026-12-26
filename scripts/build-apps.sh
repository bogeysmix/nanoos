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
PUBLIC_URL="$(stack_output "$STAGE" PublicUrl)"

for value in "$VITE_API_URL" "$POOL" "$CLIENT" "$PUBLIC_URL"; do
  if [[ -z "$value" || "$value" == "None" ]]; then
    echo "Stack $(stack_name "$STAGE") did not report its API, sign-in pool and public address. Deploy the stack first." >&2; exit 1
  fi
done

# The public site has no sign-in, so it is told nothing about one. Its API is at its own address (/public/*).
VITE_API_URL="" npm run build -w public-app
VITE_PUBLIC_URL="$PUBLIC_URL" VITE_AUTH_MODE="cognito" VITE_COGNITO_USER_POOL_ID="$POOL" VITE_COGNITO_CLIENT_ID="$CLIENT" npm run build -w admin-app
