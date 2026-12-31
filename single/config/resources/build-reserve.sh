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
    target=$(python3 -c 'import json;print(json.load(open("/var/lib/hotelqr-resources/state.json"))["settings"].get("targetGiB",80))' 2>/dev/null || echo 80)
    check_space "$path" "$((target*1048576+1572864))" "$target plus 1.5"
  else
    check_space "$path" 6815744 6.5
  fi
done
