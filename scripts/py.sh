#!/usr/bin/env bash
# Run Python inside this project's own environment (.venv), creating it on first use.
# Usage: bash scripts/py.sh <python arguments>     e.g. bash scripts/py.sh -m pytest -q
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VENV="${NANOOS_VENV:-$ROOT/.venv}"  # override only for unusual setups
STAMP="$VENV/.requirements-installed"
# This project needs Python 3.10 or newer. macOS ships 3.9 as "python3", so look for a newer one first.
new_enough() { "$1" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)' >/dev/null 2>&1; }
find_python() {
  local candidate
  for candidate in python3.14 python3.13 python3.12 python3.11 python3.10 python3 \
                   /opt/homebrew/bin/python3 /usr/local/bin/python3; do
    if command -v "$candidate" >/dev/null 2>&1 && new_enough "$candidate"; then
      command -v "$candidate"
      return 0
    fi
  done
  return 1
}
# Build the environment if it is missing, broken (for example, copied from another computer),
# or was made with a Python that is too old.
if ! "$VENV/bin/python" -m pip --version >/dev/null 2>&1 || ! new_enough "$VENV/bin/python"; then
  if ! PYTHON="$(find_python)"; then
    echo "" >&2
    echo "This project needs Python 3.10 or newer, and this computer only has an older one." >&2
    echo "Install a current Python, then run the same command again:" >&2
    echo "    brew install python@3.13" >&2
    echo "(No Homebrew? Download the installer from https://www.python.org/downloads/ )" >&2
    exit 1
  fi
  echo "Setting up the Python environment with $("$PYTHON" --version) (first run only)..." >&2
  "$PYTHON" -m venv --clear "$VENV"
  rm -f "$STAMP"
fi
# Reinstall whenever one of the requirements files changes.
if [[ ! -f "$STAMP" || "$ROOT/requirements.txt" -nt "$STAMP" || "$ROOT/requirements-runtime.txt" -nt "$STAMP" \
      || "$ROOT/requirements-photos.txt" -nt "$STAMP" ]]; then
  "$VENV/bin/python" -m pip install --quiet --upgrade pip >&2
  "$VENV/bin/python" -m pip install --quiet -r "$ROOT/requirements.txt" >&2
  touch "$STAMP"
fi
exec "$VENV/bin/python" "$@"
