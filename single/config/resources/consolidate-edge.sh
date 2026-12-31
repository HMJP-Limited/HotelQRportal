#!/bin/bash
# Build one replacement layer from a fixed compatible Caddy base, never from the
# previous rollout. The supplied tree contains only public, versioned assets.
set -euo pipefail
if [ "$#" -ne 4 ]; then echo "Usage: $0 BASE_IMAGE PUBLIC_TREE REVISION NEW_IMAGE" >&2;exit 2;fi
base=$1
src=$(realpath "$2")
revision=$3
tag=$4
[[ "$revision" =~ ^[0-9a-f]{40}$ ]]
[[ "$tag" == hotelqrportal-edge:* ]]
test -s "$src/staff/index.html"
test -s "$src/superadmin/index.html"
test -z "$(find "$src" ! -type d ! -type f -print -quit)"
if docker image inspect "$tag" >/dev/null 2>&1;then echo "Tag already exists" >&2;exit 1;fi
parent=$(docker image inspect -f '{{.Id}}' "$base")
layers=$(docker image inspect -f '{{len .RootFS.Layers}}' "$parent")
test "$layers" -lt 496 || { echo "Choose a shallower verified base image" >&2; exit 1; }
size=$(du -sk --count-links "$src" | cut -f1)
free=$(df -Pk /var/lib/docker | awk 'END{print $4}')
((free > size*3 + 262144)) || { echo "Insufficient staging space" >&2;exit 1; }
id=$(docker create --network none "$parent")
trap 'docker rm -v "$id" >/dev/null' EXIT
docker cp "$src/." "$id:/srv/"
docker commit --change "LABEL org.opencontainers.image.revision=$revision" "$id" "$tag"
test "$(docker image inspect -f '{{len .RootFS.Layers}}' "$tag")" -eq "$((layers+1))"
docker run --rm --network none --entrypoint sh "$tag" -c 'cd /srv && sha256sum staff/index.html superadmin/index.html' | (cd "$src" && sha256sum -c -)
