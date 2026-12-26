#!/usr/bin/env bash
# Build lambdas-artifact.zip: the handlers plus their runtime packages, and photo-layer.zip: the video package only the
# photo collector needs. Both for the Lambda platform (Linux arm64, Python 3.14) no matter what computer runs this.
set -euo pipefail
cd "$(dirname "$0")/.."

BUILD=".build/lambda"
LAYER=".build/photo-layer"
bash scripts/py.sh - <<'PY'
import shutil
for folder in (".build/lambda", ".build/photo-layer"):
    shutil.rmtree(folder, ignore_errors=True)
PY
mkdir -p "$BUILD" "$LAYER/python"

bash scripts/py.sh -m pip install --quiet --requirement requirements-runtime.txt --target "$BUILD" \
  --platform manylinux2014_aarch64 --python-version 3.14 --implementation cp --only-binary=:all: --upgrade

# manylinux_2_28 is Amazon Linux 2023, which the Python 3.14 Lambda runs on, and older.
bash scripts/py.sh -m pip install --quiet --requirement requirements-photos.txt --target "$LAYER/python" --no-deps \
  --platform manylinux_2_28_aarch64 --platform manylinux2014_aarch64 --python-version 3.14 --implementation cp \
  --abi cp314 --abi abi3 --only-binary=:all: --upgrade

bash scripts/py.sh - <<'PY'
import shutil, zipfile
from pathlib import Path

build = Path(".build/lambda")
shutil.copytree("handlers", build / "handlers",
                ignore=shutil.ignore_patterns("tests", "__pycache__", "*.pyc"))


def bundle(folder, name):
    artifact = Path(name)
    with zipfile.ZipFile(artifact, "w", zipfile.ZIP_DEFLATED) as made:
        for path in sorted(folder.rglob("*")):
            if path.is_file() and "__pycache__" not in path.parts and not path.name.endswith(".pyc"):
                made.write(path, path.relative_to(folder))
    print(f"Built {artifact} ({artifact.stat().st_size / 1_000_000:.1f} MB)")


bundle(build, "lambdas-artifact.zip")
bundle(Path(".build/photo-layer"), "photo-layer.zip")
PY
