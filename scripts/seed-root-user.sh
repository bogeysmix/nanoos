#!/usr/bin/env bash
# Create an admin for a stage. Usage: bash scripts/seed-root-user.sh <stage> <email> ["Their Name"]
# Cognito emails the temporary password to that address.
# This is how every admin account is made: nobody can sign themselves up.
# Safe to run again: if the account already exists, it makes sure its row says active admin.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib/stage-stack.sh
STAGE="${1:-}"; EMAIL="${2:-${ROOT_USER_EMAIL:-}}"; NAME="${3:-Root Admin}"; require_stage "$STAGE"
[[ -z "$EMAIL" ]] && { echo "Usage: $0 <stage> <email> [\"Their Name\"]" >&2; exit 1; }
[[ "$NAME" == *[\"\\]* ]] && { echo "Leave quotes and backslashes out of the name." >&2; exit 1; }

POOL="$(stack_output "$STAGE" UserPoolId)"
TABLE="$(stack_output "$STAGE" UsersTableName)"
SUB="$(aws cognito-idp admin-get-user --region "$REGION" --user-pool-id "$POOL" --username "$EMAIL" \
  --query "UserAttributes[?Name=='sub'].Value" --output text 2>/dev/null || true)"
if [[ -n "$SUB" ]]; then
  DONE="This account already existed. It is an active admin: $EMAIL"
else
  SUB="$(aws cognito-idp admin-create-user --region "$REGION" --user-pool-id "$POOL" --username "$EMAIL" \
    --user-attributes Name=email,Value="$EMAIL" Name=email_verified,Value=true \
    --desired-delivery-mediums EMAIL --query "User.Attributes[?Name=='sub'].Value" --output text)"
  DONE="Admin created. A temporary password was emailed to: $EMAIL"
fi
aws dynamodb put-item --region "$REGION" --table-name "$TABLE" --item "{
  \"userId\": {\"S\": \"$SUB\"}, \"role\": {\"S\": \"admin\"}, \"name\": {\"S\": \"$NAME\"},
  \"email\": {\"S\": \"$EMAIL\"}, \"status\": {\"S\": \"active\"}}"
echo "$DONE"
