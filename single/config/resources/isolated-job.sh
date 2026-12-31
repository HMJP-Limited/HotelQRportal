#!/bin/sh
set -eu
: "${BUILD_VOLUME:?Choose a build directory}"
test -d "$BUILD_VOLUME"
base=$(realpath "$BUILD_VOLUME")

umask 077
exec 9>"/tmp/.ladylynx-packaging"
flock -n 9 || { echo "Another package is being built" >&2; exit 1; }
sh "$(dirname "$0")/build-reserve.sh" "$base"
TMPDIR=$(mktemp -d "$base/build-XXXXXXXX")
export TMPDIR
trap 'rm -rf -- "$TMPDIR"' EXIT
python3 -I "$(dirname "$0")/build-budget.py" "$@"
