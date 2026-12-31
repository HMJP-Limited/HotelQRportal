#!/bin/sh
# Bootstrap the shared cache once, then use only verified, job-local inputs.
set -eu
cache=${HOTELQR_INPUT_CACHE:-/var/cache/hotelqr-build}
mkdir -p -m 700 "$cache"
for pair in v22.3.27:ad723ed7dad32f9459f7a9de1fd6d718cf713c4809c2431503bea62ce8f786e6 v45.7.0:911cf1d9f6f0af55971f53a3e316b5c22706eaba6c54095f976446932c3cfd82;do
  file=electron-${pair%:*}-win32-x64.zip
  hash=${pair#*:}
  if [ ! -e "$cache/$file" ];then
    src=${2:?Supply a trusted seed directory}/$file
    test -f "$src" && test ! -L "$src" || exit 1
    printf '%s  %s\n' "$hash" "$src" | sha256sum -c -
    ln "$src" "$cache/$file"
  fi
  sh "$(dirname "$0")/shared-input.sh" "$cache/$file" "$1/$file" "$hash"
done
