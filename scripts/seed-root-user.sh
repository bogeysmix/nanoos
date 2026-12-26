#!/usr/bin/env bash
# Create an admin for a stage. Usage: bash scripts/seed-root-user.sh <stage> <email> ["Their Name"]
# Cognito emails the invitation (serverless.yml, InviteMessageTemplate) with a temporary password to that address.
# With NO_EMAIL=1 the account is made and nothing is sent. To send the invitation later:
#   aws cognito-idp admin-create-user --user-pool-id <pool> --username <email> --message-action RESEND
# This is how every admin account is made: nobody can sign themselves up, and whoever is invited from the console's
# People page is a viewer. An admin makes workspaces, asks the models (AWS bills for that), invites people and reads everything.
# Safe to run again: if the account already exists, it makes sure its row says active admin. So this also turns a
# viewer into an admin.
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
    --desired-delivery-mediums EMAIL ${NO_EMAIL:+--message-action SUPPRESS} --query "User.Attributes[?Name=='sub'].Value" --output text)"
  if [[ -n "${NO_EMAIL:-}" ]]; then DONE="Admin created. Nothing was emailed to: $EMAIL"
  else DONE="Admin created. A temporary password was emailed to: $EMAIL"; fi
fi
aws dynamodb put-item --region "$REGION" --table-name "$TABLE" --item "{
  \"userId\": {\"S\": \"$SUB\"}, \"role\": {\"S\": \"admin\"}, \"name\": {\"S\": \"$NAME\"},
  \"email\": {\"S\": \"$EMAIL\"}, \"status\": {\"S\": \"active\"}}"
echo "$DONE"
