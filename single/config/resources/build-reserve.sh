#!/bin/sh
set -eu
# Keep 5 GiB free after the anticipated 1.5 GiB packaging burst.
for path do
  free=$(df -Pk "$path" | awk 'END {print $4}')
  [ "$free" -ge 6815744 ] || { echo "Build suspended. Need 6.5 GiB available at $path" >&2; exit 1; }
done
