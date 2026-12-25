#!/usr/bin/env bash
# Upload the built apps and refresh CloudFront. Usage: scripts/deploy-web.sh <stage>
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib/stage-stack.sh
STAGE="${1:-}"; require_stage "$STAGE"

publish() { # publish <app-folder> <BucketOutput> <DistributionOutput>
  local bucket dist
  bucket="$(stack_output "$STAGE" "$2")"; dist="$(stack_output "$STAGE" "$3")"
  # What Vite names by its content (assets/) can be cached for ever. index.html must never be. Other files
  # keep their name from one build to the next (icons, robots.txt), so they are cached for an hour.
  aws s3 sync "$1/dist/assets" "s3://$bucket/assets" --region "$REGION" --delete \
    --cache-control "public,max-age=31536000,immutable"
  aws s3 sync "$1/dist" "s3://$bucket" --region "$REGION" --delete --exclude "assets/*" --exclude "index.html" \
    --cache-control "public,max-age=3600"
  aws s3 cp "$1/dist/index.html" "s3://$bucket/index.html" --region "$REGION" \
    --cache-control "no-cache" --content-type "text/html; charset=utf-8"
  aws cloudfront create-invalidation --distribution-id "$dist" --paths "/index.html" "/favicon.svg" "/robots.txt" >/dev/null
}

publish public-app PublicBucketName PublicDistributionId
publish admin-app AdminBucketName AdminDistributionId
echo "Public site: $(stack_output "$STAGE" PublicUrl)"
echo "Admin:       $(stack_output "$STAGE" AdminUrl)"
