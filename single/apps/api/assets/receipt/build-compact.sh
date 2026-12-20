#!/bin/sh
# Rebuild with fonttools 4.61.1. The original Inter fonts remain available for other scripts.
set -eu
cd "$(dirname "$0")"
for weight in 400 500; do
  python3 -m fontTools.subset "inter-$weight.ttf" \
    --unicodes=U+0020-007E,U+00A0-00FF,U+2000-206F,U+20A0-20CF,U+2212 \
    --layout-features='kern,liga,clig' --no-hinting --output-file="compact-$weight.ttf"
done
