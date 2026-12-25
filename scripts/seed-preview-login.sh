#!/usr/bin/env bash
# Give a preview its shared reviewer sign-in (an admin). Usage: scripts/seed-preview-login.sh pr-<number>
# The pipeline runs this after every preview deploy. Safe to run again: it keeps the same
# account and puts the password back to the shared one. No email is sent.
# The password comes from PREVIEW_LOGIN_PASSWORD in the environment (scripts/lib/preview-login.sh).
# Without it the preview gets no shared sign-in, and one it was given before is removed.
# Refuses prod. Production's admin is made with scripts/seed-root-user.sh instead.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib/stage-stack.sh
source scripts/lib/preview-login.sh
STAGE="${1:-}"; require_preview_stage "$STAGE"

POOL="$(stack_output "$STAGE" UserPoolId)"
TABLE="$(stack_output "$STAGE" UsersTableName)"
if [[ -z "$POOL" || "$POOL" == "None" || -z "$TABLE" || "$TABLE" == "None" ]]; then
  echo "Stack $(stack_name "$STAGE") has no user pool or users table. Deploy the preview first." >&2
  exit 1
fi

SUB="$(aws cognito-idp admin-get-user --region "$REGION" --user-pool-id "$POOL" --username "$PREVIEW_LOGIN_EMAIL" \
  --query "UserAttributes[?Name=='sub'].Value" --output text 2>/dev/null || true)"
if [[ -z "$PREVIEW_LOGIN_PASSWORD" ]]; then
  if [[ -n "$SUB" && "$SUB" != "None" ]]; then
    aws cognito-idp admin-delete-user --region "$REGION" --user-pool-id "$POOL" --username "$PREVIEW_LOGIN_EMAIL"
    aws dynamodb delete-item --region "$REGION" --table-name "$TABLE" --key "{\"userId\": {\"S\": \"$SUB\"}}"
    echo "Removed the shared sign-in $STAGE was given before."
  fi
  echo "PREVIEW_LOGIN_PASSWORD is not set, so $STAGE has no shared sign-in."
  echo "The public site needs none. To open the admin console, set"
  echo "PREVIEW_LOGIN_PASSWORD (README, \"One-time setup in CircleCI\") and run this pull request's checks again."
  exit 0
fi
if [[ -z "$SUB" || "$SUB" == "None" ]]; then
  SUB="$(aws cognito-idp admin-create-user --region "$REGION" --user-pool-id "$POOL" --username "$PREVIEW_LOGIN_EMAIL" \
    --user-attributes Name=email,Value="$PREVIEW_LOGIN_EMAIL" Name=email_verified,Value=true \
    --message-action SUPPRESS --query "User.Attributes[?Name=='sub'].Value" --output text)"
fi
# A permanent password, so the reviewer is not asked to choose a new one on first sign-in.
aws cognito-idp admin-set-user-password --region "$REGION" --user-pool-id "$POOL" --username "$PREVIEW_LOGIN_EMAIL" \
  --password "$PREVIEW_LOGIN_PASSWORD" --permanent
aws dynamodb put-item --region "$REGION" --table-name "$TABLE" --item "{
  \"userId\": {\"S\": \"$SUB\"}, \"role\": {\"S\": \"admin\"}, \"name\": {\"S\": \"$PREVIEW_LOGIN_NAME\"},
  \"email\": {\"S\": \"$PREVIEW_LOGIN_EMAIL\"}, \"status\": {\"S\": \"active\"}}"
echo "Preview sign-in ready on $STAGE: $PREVIEW_LOGIN_EMAIL"
