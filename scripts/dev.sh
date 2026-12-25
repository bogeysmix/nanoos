#!/usr/bin/env bash
# Start everything for local development in one terminal. Press Ctrl+C to stop all three.
set -euo pipefail
cd "$(dirname "$0")/.."
# Install the packages when nothing is installed yet, or when the list of packages has changed since the last install.
if [ ! -d node_modules ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  npm install
fi
trap 'kill 0' EXIT INT TERM
bash scripts/py.sh scripts/dev_api.py &
npm run dev -w public-app &
npm run dev -w admin-app &
echo ""
echo "  Public site:   http://localhost:5183"
echo "  Admin console: http://localhost:5184"
echo "  Press Ctrl+C to stop."
wait
