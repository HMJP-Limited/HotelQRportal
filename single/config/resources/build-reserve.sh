#!/bin/sh
set -eu
# Always check the production disk, including when packaging uses tmpfs.
check_space() {
  free=$(df -Pk "$1" | awk 'END {print $4}')
  [ "$free" -ge "$2" ] || { echo "Build suspended. Need $3 GiB available at $1" >&2; exit 1; }
}
check_space / 41943040 40
for path do
  if [ "$(stat -c %d "$path")" = "$(stat -c %d /)" ]; then
    check_space "$path" 43515904 41.5
  else
    check_space "$path" 6815744 6.5
  fi
done
