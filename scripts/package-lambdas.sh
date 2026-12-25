#!/usr/bin/env bash
# Build lambdas-artifact.zip: the handlers plus their runtime packages, built for
# the Lambda platform (Linux arm64, Python 3.14) no matter what computer runs this.
set -euo pipefail
cd "$(dirname "$0")/.."

BUILD=".build/lambda"
bash scripts/py.sh - <<'PY'
import shutil; shutil.rmtree(".build/lambda", ignore_errors=True)
PY
mkdir -p "$BUILD"

bash scripts/py.sh -m pip install --quiet --requirement requirements-runtime.txt --target "$BUILD" \
  --platform manylinux2014_aarch64 --python-version 3.14 --implementation cp --only-binary=:all: --upgrade

bash scripts/py.sh - <<'PY'
import shutil, zipfile
from pathlib import Path

build = Path(".build/lambda")
shutil.copytree("handlers", build / "handlers",
                ignore=shutil.ignore_patterns("tests", "__pycache__", "*.pyc"))
artifact = Path("lambdas-artifact.zip")
with zipfile.ZipFile(artifact, "w", zipfile.ZIP_DEFLATED) as bundle:
    for path in sorted(build.rglob("*")):
        if path.is_file() and "__pycache__" not in path.parts and not path.name.endswith(".pyc"):
            bundle.write(path, path.relative_to(build))
print(f"Built {artifact} ({artifact.stat().st_size / 1_000_000:.1f} MB)")
PY
