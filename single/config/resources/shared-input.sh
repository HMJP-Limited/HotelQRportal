#!/bin/sh
# Reuse a verified package archive from a shared immutable cache in disposable builds.
set -eu
src=$(realpath -e "$1")
out=$2
test -f "$src" && test ! -e "$out" && test ! -L "$out"
test "$(sha256sum "$src"|cut -d' ' -f1)" = "$3"
# Reflink where available, otherwise isolate writes with a private copy.
cp --reflink=auto -- "$src" "$out"
chmod 400 "$out"
test "$(sha256sum "$out"|cut -d' ' -f1)" = "$3"
