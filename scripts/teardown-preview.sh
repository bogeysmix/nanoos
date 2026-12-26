#!/usr/bin/env bash
# Remove a preview stage completely. Refuses to run against prod.
# Usage: scripts/teardown-preview.sh pr-<number>
# The pipeline does the same thing through scripts/ci-teardown-preview.sh; this is the
# by-hand spelling of it, so there is one way a preview is removed.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib/stage-stack.sh
STAGE="${1:-}"; require_preview_stage "$STAGE"
PR_NUMBER="${STAGE#pr-}" exec bash scripts/ci-teardown-preview.sh
