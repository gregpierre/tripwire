#!/usr/bin/env bash
# Build the Lambda deployment package.
#
# Dependencies are installed for the Lambda runtime's platform rather than
# whatever this machine happens to be — cryptography (a PyJWT dependency) ships
# compiled wheels, and an arm64 macOS wheel will not run on x86_64 Lambda.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUILD="$ROOT/build"
STAGE="$BUILD/package"
ZIP="$BUILD/tripwire.zip"

rm -rf "$STAGE" "$ZIP"
mkdir -p "$STAGE"

echo "==> installing dependencies for the Lambda runtime"
python3 -m pip install \
  --quiet \
  --target "$STAGE" \
  --platform manylinux2014_x86_64 \
  --implementation cp \
  --python-version 3.12 \
  --only-binary=:all: \
  --upgrade \
  -r "$ROOT/requirements.txt"

echo "==> adding application code"
cp -R "$ROOT/backend" "$STAGE/backend"

# boto3 is provided by the Lambda runtime; shipping our own only makes the
# package bigger and the cold start slower.
rm -rf "$STAGE"/boto3* "$STAGE"/botocore* "$STAGE"/s3transfer*
find "$STAGE" -name '__pycache__' -type d -prune -exec rm -rf {} +
find "$STAGE" -name '*.dist-info' -type d -prune -exec rm -rf {} +
find "$STAGE" -name 'tests' -type d -prune -exec rm -rf {} +

echo "==> zipping"
(cd "$STAGE" && zip -qr "$ZIP" .)

echo "built $ZIP ($(du -h "$ZIP" | cut -f1))"
