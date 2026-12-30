#!/bin/sh
set -eu
: "${BUILD_VOLUME:?Choose a build directory}"
test -d "$BUILD_VOLUME"
base=$(realpath "$BUILD_VOLUME")
sh "$(dirname "$0")/build-reserve.sh" "$base"
umask 077
exec 9>"$base/.ladylynx-packaging"
flock -n 9
TMPDIR=$(mktemp -d "$base/build-XXXXXXXX")
export TMPDIR
trap 'rm -rf -- "$TMPDIR"' EXIT
"$@"
